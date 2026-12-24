package main

import (
	"database/sql"
	"errors"
	"golang.org/x/crypto/bcrypt"
	"strings"
	"time"
)

type loginInput struct {
	identity
	Code, Name, Password, NewPassword string
	MFA                               bool
	ID                                int64
}

func passwordHash(password string) ([]byte, error) {
	if len([]rune(password)) < 12 || len(password) > 72 {
		return nil, errors.New("invalid password length")
	}
	return bcrypt.GenerateFromPassword([]byte(password), 12)
}

// 미등록 이메일은 코드 인증이 끝난 후에만 가입 승인 목록에 나타난다.
func (a *accounts) register(email string) error {
	if email == "" || group(email) {
		return denied
	}
	if _, err := a.db.Exec("INSERT INTO accounts(email,role,active) VALUES($1,'viewer',false) ON CONFLICT DO NOTHING", email); err != nil {
		return err
	}
	return a.issue(email, true)
}
func checkPassword(tx *sql.Tx, email, password string, hash []byte) error {
	if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil {
		if _, err := tx.Exec(`UPDATE accounts SET failures=failures+1,blocked_until=CASE WHEN failures>=4 THEN now()+interval '5 minutes' END WHERE email=$1`, email); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		return denied
	}
	_, e := tx.Exec("UPDATE accounts SET failures=0,blocked_until=NULL WHERE email=$1", email)
	return e
}
func (a *accounts) login(in loginInput) (string, error) {
	if in.Email == "" || len(in.Password) > 72 {
		return "", denied
	}
	tx, e := a.db.Begin()
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	var hash []byte
	var mfa, active bool
	var blocked sql.NullTime
	if e = tx.QueryRow("SELECT password_hash,mfa,active,blocked_until FROM accounts WHERE email=$1 FOR UPDATE", in.Email).Scan(&hash, &mfa, &active, &blocked); e != nil {
		return "", e
	}
	if len(hash) == 0 || blocked.Valid && time.Now().Before(blocked.Time) {
		return "", denied
	}
	if e = checkPassword(tx, in.Email, in.Password, hash); e != nil {
		return "", e
	}
	if !active {
		if e = tx.Commit(); e != nil {
			return "", e
		}
		return "pending", nil
	}
	d, e := policy(tx, false)
	if e != nil {
		return "", e
	}
	if d.role(everyone, in.Email) == 0 {
		return "", denied
	}
	if mfa || d.forced(in.Email) {
		if in.Code == "" {
			if e = tx.Commit(); e != nil {
				return "", e
			}
			return "challenge", a.issue(in.Email, false)
		}
		if e = a.consume(tx, in.Email, in.Code); e != nil {
			return "", e
		}
	}
	return mintToken(tx, in.Email, "")
}

func (a *accounts) enroll(in loginInput) (string, error) {
	hash, e := passwordHash(in.Password)
	if e != nil {
		return "", e
	}
	tx, e := a.db.Begin()
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	d, e := policy(tx, true)
	if e != nil {
		return "", e
	}
	var active bool
	if e = tx.QueryRow("SELECT active FROM accounts WHERE email=$1 AND password_hash IS NULL FOR UPDATE", in.Email).Scan(&active); e != nil {
		return "", e
	}
	if e = a.consume(tx, in.Email, in.Code); e != nil {
		return "", e
	}
	if _, e = tx.Exec("DELETE FROM credentials WHERE email=$1", in.Email); e != nil {
		return "", e
	}
	if _, e = tx.Exec("UPDATE accounts SET password_hash=$2,verified=true,mfa=$3 WHERE email=$1", in.Email, hash, in.MFA); e != nil {
		return "", e
	}
	if !active || d.role(everyone, in.Email) == 0 {
		d[everyone].Requests[in.Email] = viewer
		if e = d.record(tx, in.Email, everyone, "request", in.Email, auditState{}, auditState{Pending: viewer}); e != nil {
			return "", e
		}
		if e = d.write(tx); e != nil {
			return "", e
		}
		return "pending", tx.Commit()
	}
	return mintToken(tx, in.Email, "")
}

func (a *accounts) security(user string, in loginInput) error {
	tx, e := a.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var old []byte
	if e = tx.QueryRow("SELECT password_hash FROM accounts WHERE email=$1 AND active AND (blocked_until IS NULL OR blocked_until<=now()) FOR UPDATE", user).Scan(&old); e != nil {
		return e
	}
	if e = checkPassword(tx, user, in.Password, old); e != nil {
		return e
	}
	if strings.TrimSpace(in.NewPassword) != "" {
		old, e = passwordHash(in.NewPassword)
		if e != nil {
			return e
		}
	}
	if _, e = tx.Exec("UPDATE accounts SET password_hash=$2,mfa=$3,code=NULL,reset_hash=NULL WHERE email=$1", user, old, in.MFA); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM credentials WHERE email=$1", user); e != nil {
		return e
	}
	return tx.Commit()
}
