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
	return e
}

func digest(s string) []byte { h := sha256.Sum256([]byte(s)); return h[:] }

func (a *accounts) hash(email, code string) []byte {
	h := hmac.New(sha256.New, []byte(a.key))
	h.Write([]byte(email + "\x00" + code))
	return h.Sum(nil)
}

func (a *accounts) issue(email string) error {
	_, domain, _ := strings.Cut(email, "@")
	for _, allowed := range strings.Split(os.Getenv("FLOOKS_ALLOWED_DOMAINS"), ",") {
		if domain != "" && strings.EqualFold(strings.TrimSpace(allowed), domain) {
			if _, e := a.db.Exec("INSERT INTO accounts(email,role) VALUES($1,'viewer') ON CONFLICT DO NOTHING", email); e != nil {
				return e
			}
			break
		}
	}
	n, e := rand.Int(rand.Reader, big.NewInt(100000000))
	if e != nil {
		return e
	}
	code := fmt.Sprintf("%08d", n)
	result, e := a.db.Exec(`UPDATE accounts SET code=$2,sent=now(),attempts=0
 WHERE email=$1 AND active AND (sent IS NULL OR sent<now()-interval '1 minute')`, email, a.hash(email, code))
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

// 행 잠금 안에서 인증코드 소비와 세션 생성을 함께 처리한다.
func (a *accounts) mint(email, code, name string) (string, error) {
	tx, e := a.db.Begin()
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	var hash []byte
	e = tx.QueryRow(`SELECT code FROM accounts WHERE email=$1 AND active
 AND ($2 OR (attempts<5 AND code IS NOT NULL AND sent>now()-interval '5 minutes')) FOR UPDATE`, email, name != "").Scan(&hash)
	if e != nil {
		return "", e
	}
	hours := 24 * 30
	if name == "" {
		hours = 12
		if !hmac.Equal(hash, a.hash(email, code)) {
			if _, e = tx.Exec("UPDATE accounts SET attempts=attempts+1 WHERE email=$1", email); e != nil {
				return "", e
			}
			return "", tx.Commit()
		}
		if _, e = tx.Exec("UPDATE accounts SET code=NULL WHERE email=$1", email); e != nil {
			return "", e
		}
	}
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

func (a *accounts) save(actor string, u identity) error {
	tx, e := a.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	// 관리자 두 명이 동시에 서로를 비활성화하지 못하도록 변경을 직렬화한다.
	if _, e = tx.Exec("LOCK TABLE accounts IN SHARE ROW EXCLUSIVE MODE"); e != nil {
		return e
	}
	var allowed bool
	if e = tx.QueryRow("SELECT active AND role='admin' FROM accounts WHERE email=$1", actor).Scan(&allowed); e != nil {
		return e
	}
	if !allowed {
		return errors.New("administrator no longer active")
	}
	_, e = tx.Exec(`INSERT INTO accounts(email,role,active) VALUES($1,$2,$3)
 ON CONFLICT(email) DO UPDATE SET role=$2,active=$3,code=NULL`, u.Email, u.Role, u.Active)
	if e != nil {
		return e
	}
	if u.Role != "editor" {
		if _, e = tx.Exec("UPDATE dashboard_shares SET permission='view' WHERE email=$1", u.Email); e != nil {
			return e
		}
	}
	// 승격 전 발급한 토큰에 새 권한이 생기지 않게 한다.
	if _, e = tx.Exec("DELETE FROM credentials WHERE email=$1", u.Email); e != nil {
		return e
	}
	return tx.Commit()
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
 WHERE digest=$1 AND active AND expires>now() AND (name IS NOT NULL)=$2`, digest(secret), u.pat).Scan(&u.Email, &u.Role, &u.Active)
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
		var input struct {
			identity
			Code, Name string
			ID         int64
		}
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
				send(Row{"enabled": true, "user": u})
			}
			return
		case "POST code":
			if input.Email == "" {
				fail(400, "invalid email")
				return
			}
			if a.issue(input.Email) != nil {
				fail(503, "could not send email")
				return
			}
			send(ok)
			return
		case "POST verify":
			token, e := a.mint(input.Email, input.Code, "")
			if e != nil && !errors.Is(e, sql.ErrNoRows) {
				dbFail()
				return
			}
			if token == "" {
				fail(401, "invalid or expired code")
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
		if strings.HasSuffix(op, " users") && u.Role != "admin" {
			fail(403, "admin required")
			return
		}
		switch op {
		case "GET users":
			rows, e := a.db.Query("SELECT email,role,active FROM accounts ORDER BY email")
			if e != nil {
				dbFail()
				return
			}
			defer rows.Close()
			list := []identity{}
			for rows.Next() {
				var item identity
				if rows.Scan(&item.Email, &item.Role, &item.Active) != nil {
					dbFail()
					return
				}
				list = append(list, item)
			}
			if rows.Err() != nil {
				dbFail()
				return
			}
			send(list)
		case "POST users":
			if input.Email == "" || input.Email == u.Email || (input.Role != "admin" && input.Role != "editor" && input.Role != "viewer") {
				fail(400, "invalid account or self update")
				return
			}
			if a.save(u.Email, input.identity) != nil {
				dbFail()
				return
			}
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
			token, e := a.mint(u.Email, "", name)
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
