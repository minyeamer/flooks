package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"net/mail"
	"os"
	"strings"
	"time"

	_ "github.com/lib/pq"
)

type accounts struct {
	db   *sql.DB
	key  string
	send func(string, string) error
}
type identity struct {
	Email  string `json:"email"`
	Role   string `json:"role"`
	Active bool   `json:"active"`
	pat    bool
}
type accountKey struct{}

func current(r *http.Request) identity {
	u, _ := r.Context().Value(accountKey{}).(identity)
	return u
}

func canEdit(r *http.Request) bool { return current(r).Role != "viewer" }

func address(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	a, e := mail.ParseAddress(s)
	if e != nil || a.Address != s || len(s) > 254 || strings.ContainsAny(s, "\r\n") {
		return ""
	}
	return s
}

func openAccounts() (*accounts, error) {
	switch os.Getenv("FLOOKS_AUTH") {
	case "":
		return nil, nil
	case "email":
	default:
		return nil, errors.New("invalid FLOOKS_AUTH")
	}
	admin := address(os.Getenv("FLOOKS_ADMIN_EMAIL"))
	key := os.Getenv("FLOOKS_AUTH_KEY")
	if admin == "" || len(key) < 32 || os.Getenv("SMTP_HOST") == "" || address(os.Getenv("SMTP_FROM")) == "" {
		return nil, errors.New("missing or invalid email authentication settings")
	}
	db, e := sql.Open("postgres", "sslmode=disable connect_timeout=5")
	if e != nil {
		return nil, e
	}
	db.SetMaxOpenConns(10)
	a := &accounts{db, key, sendCode}
	if e = a.init(admin); e != nil {
		db.Close()
		return nil, e
	}
	return a, nil
}

func (a *accounts) init(admin string) error {
	_, e := a.db.Exec(`
 CREATE TABLE IF NOT EXISTS accounts(
 email text PRIMARY KEY, role text NOT NULL CHECK(role IN ('admin','editor','viewer')),
 active boolean NOT NULL DEFAULT true, code bytea, sent timestamptz, attempts int NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS dashboard_shares(
 dashboard text NOT NULL, email text REFERENCES accounts NOT NULL,
 permission text NOT NULL CHECK(permission IN ('view','edit')),PRIMARY KEY(dashboard,email));
 CREATE TABLE IF NOT EXISTS credentials(
 id bigserial PRIMARY KEY, email text REFERENCES accounts NOT NULL,
 digest bytea UNIQUE NOT NULL, name text, expires timestamptz NOT NULL);
 CREATE INDEX IF NOT EXISTS credentials_email ON credentials(email);`)
	if e != nil {
		return e
	}
	_, e = a.db.Exec("INSERT INTO accounts(email,role) SELECT $1,'admin' WHERE NOT EXISTS (SELECT FROM accounts) ON CONFLICT DO NOTHING", admin)
	if e != nil {
		return e
	}
	return a.migrate(admin)
}

func digest(s string) []byte { h := sha256.Sum256([]byte(s)); return h[:] }

func (a *accounts) hash(email, code string) []byte {
	h := hmac.New(sha256.New, []byte(a.key))
	h.Write([]byte(email + "\x00" + code))
	return h.Sum(nil)
}

func newCode() (string, error) {
	n, e := rand.Int(rand.Reader, big.NewInt(100000000))
	if e != nil {
		return "", e
	}
	return fmt.Sprintf("%08d", n), nil
}
func (a *accounts) issue(email string, enrollment bool) error {
	code, e := newCode()
	if e != nil {
		return e
	}
	result, e := a.db.Exec(`UPDATE accounts SET code=$2,sent=now(),attempts=0
 WHERE email=$1 AND ((active AND NOT $3) OR ($3 AND password_hash IS NULL)) AND (sent IS NULL OR sent<now()-interval '1 minute')`, email, a.hash(email, code), enrollment)
	if e != nil {
		return e
	}
	if count, _ := result.RowsAffected(); count == 1 {
		return a.send(email, code)
	}
	return nil
}

const cookieName = "flooks_session"

func sessionCookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: value, Path: "/api", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: age})
}

func (a *accounts) consume(tx *sql.Tx, email, code string) error {
	var hash []byte
	if e := tx.QueryRow(`SELECT code FROM accounts WHERE email=$1 AND attempts<5 AND code IS NOT NULL AND sent>now()-interval '5 minutes' FOR UPDATE`, email).Scan(&hash); e != nil {
		return e
	}
	if !hmac.Equal(hash, a.hash(email, code)) {
		if _, e := tx.Exec("UPDATE accounts SET attempts=attempts+1 WHERE email=$1", email); e != nil {
			return e
		}
		if e := tx.Commit(); e != nil {
			return e
		}
		return denied
	}
	_, e := tx.Exec("UPDATE accounts SET code=NULL,sent=NULL WHERE email=$1", email)
	return e
}
func mintToken(tx *sql.Tx, email, name string) (string, error) {
	hours := 12
	if name != "" {
		hours = 24 * 30
	}
	var e error
	raw := make([]byte, 32)
	rand.Read(raw)
	value := base64.RawURLEncoding.EncodeToString(raw)
	if _, e = tx.Exec("DELETE FROM credentials WHERE expires<=now()"); e != nil {
		return "", e
	}
	_, e = tx.Exec("INSERT INTO credentials(email,digest,name,expires) VALUES($1,$2,NULLIF($3,''),now()+$4*interval '1 hour')", email, digest(value), name, hours)
	if e != nil {
		return "", e
	}
	return value, tx.Commit()
}

func (a *accounts) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := r.URL.Path
		const prefix = "/api/v1/auth/"
		isAccount := strings.HasPrefix(path, prefix)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		send := func(v any) { json.NewEncoder(w).Encode(v) }
		fail := func(status int, msg string) { w.WriteHeader(status); send(Row{"error": msg}) }
		if a == nil {
			if path == prefix+"session" {
				send(Row{"enabled": false})
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		bearer := r.Header.Get("Authorization")
		if !localRequest(r) && !(bearer != "" && !isAccount && localHost(r.Host) && r.Header.Get("Origin") == "") {
			fail(403, "local origin required")
			return
		}
		if r.Method == "GET" && (path == "/api/health" || path == "/api/v1/health") {
			send(Row{"status": "ok"})
			return
		}
		var u identity
		var secret string
		if bearer != "" {
			if isAccount || !strings.HasPrefix(bearer, "Bearer ") {
				fail(401, "session required")
				return
			}
			u.pat = true
			secret = strings.TrimPrefix(bearer, "Bearer ")
		} else if c, e := r.Cookie(cookieName); e == nil {
			secret = c.Value
		}
		dbFail := func() { fail(503, "account service unavailable") }
		if secret != "" {
			e := a.db.QueryRowContext(r.Context(), `SELECT email, role, active FROM credentials JOIN accounts USING(email)
 WHERE digest=$1 AND active AND password_hash IS NOT NULL AND expires>now() AND (name IS NOT NULL)=$2`, digest(secret), u.pat).Scan(&u.Email, &u.Role, &u.Active)
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				dbFail()
				return
			}
		}
		if !isAccount {
			if u.Email == "" {
				fail(401, "login required")
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), accountKey{}, u)))
			return
		}
		op := r.Method + " " + strings.TrimPrefix(path, prefix)
		var input loginInput
		if r.Method == "POST" {
			if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") || json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&input) != nil {
				fail(400, "expected JSON")
				return
			}
			input.Email = address(input.Email)
		}
		ok := Row{"ok": true}
		switch op {
		case "GET session":
			if u.Email == "" {
				send(Row{"enabled": true})
			} else {
				d, e := policy(a.db, false)
				if e != nil {
					dbFail()
					return
				}
				var mfa bool
				if e = a.db.QueryRow("SELECT mfa FROM accounts WHERE email=$1", u.Email).Scan(&mfa); e != nil {
					dbFail()
					return
				}
				send(Row{"enabled": true, "user": u, "level": d.role(everyone, u.Email), "mfa": mfa, "forced": d.forced(u.Email)})
			}
			return
		case "POST reset-code":
			if input.Email != "" && !a.requestReset(input.Email) {
				fail(429, "please retry later")
				return
			}
			send(ok)
			return
		case "POST reset":
			if a.reset(input) != nil {
				fail(400, "invalid reset code or password")
				return
			}
			send(ok)
			return
		case "POST code":
			if input.Email == "" {
				fail(400, "invalid email")
				return
			}
			if a.register(input.Email) != nil {
				fail(503, "could not send email")
				return
			}
			send(ok)
			return
		case "POST verify", "POST login":
			var token string
			var e error
			if op == "POST verify" {
				token, e = a.enroll(input)
			} else {
				token, e = a.login(input)
			}
			if e != nil || token == "" {
				fail(401, "invalid credentials or pending approval")
				return
			}
			if token == "pending" || token == "challenge" {
				send(Row{"step": token})
				return
			}
			sessionCookie(w, token, 43200)
			send(ok)
			return
		case "POST logout":
			if _, e := a.db.Exec("DELETE FROM credentials WHERE digest=$1 AND name IS NULL", digest(secret)); e != nil {
				dbFail()
				return
			}
			sessionCookie(w, "", -1)
			send(ok)
			return
		}
		if u.Email == "" {
			fail(401, "login required")
			return
		}
		switch op {
		case "GET users", "POST users":
			x := decision{Key: everyone, Subject: input.Email, Action: "grant", Level: map[string]int{"viewer": viewer, "editor": editor, "admin": manager}[input.Role]}
			if !input.Active {
				x.Action = "remove"
			}
			a.legacy(w, r, u, everyone, x)
		case "POST security":
			if a.security(u.Email, input) != nil {
				fail(400, "security update failed")
				return
			}
			sessionCookie(w, "", -1)
			send(ok)
		case "GET tokens":
			rows, e := a.db.Query("SELECT id,name,expires FROM credentials WHERE email=$1 AND name IS NOT NULL AND expires>now() ORDER BY id DESC", u.Email)
			if e != nil {
				dbFail()
				return
			}
			defer rows.Close()
			list := []Row{}
			for rows.Next() {
				var id int64
				var name string
				var expires time.Time
				if rows.Scan(&id, &name, &expires) != nil {
					dbFail()
					return
				}
				list = append(list, Row{"id": id, "name": name, "expires": expires})
			}
			if rows.Err() != nil {
				dbFail()
				return
			}
			send(list)
		case "POST tokens":
			name := strings.TrimSpace(input.Name)
			if name == "" || len(name) > 120 {
				fail(400, "invalid token name")
				return
			}
			tx, e := a.db.Begin()
			if e != nil {
				dbFail()
				return
			}
			defer tx.Rollback()
			if e = tx.QueryRow("SELECT email FROM accounts WHERE email=$1 AND active FOR UPDATE", u.Email).Scan(&u.Email); e != nil {
				dbFail()
				return
			}
			// 계정 잠금을 기다리는 사이에 비밀번호가 재설정되었을 수 있다.
			if e = tx.QueryRow("SELECT email FROM credentials WHERE email=$1 AND digest=$2 AND expires>now()", u.Email, digest(secret)).Scan(&u.Email); e != nil {
				fail(401, "session required")
				return
			}
			token, e := mintToken(tx, u.Email, name)
			if e != nil {
				dbFail()
				return
			}
			send(Row{"token": token})
		case "POST revoke":
			if _, e := a.db.Exec("DELETE FROM credentials WHERE id=$1 AND email=$2 AND name IS NOT NULL", input.ID, u.Email); e != nil {
				dbFail()
				return
			}
			send(ok)
		default:
			fail(404, "unknown endpoint")
		}
	})
}
