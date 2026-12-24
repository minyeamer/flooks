package main

import (
	"crypto/hmac"
	"log"
	"time"
)

// 발송 지연이나 SMTP 오류가 계정 등록 여부를 드러내지 않도록 응답과 분리한다.
var resetWorkers = make(chan struct{}, 4)

func (a *accounts) requestReset(email string) bool {
	select {
	case resetWorkers <- struct{}{}:
	default:
		return false
	}
	go func() {
		defer func() { <-resetWorkers }()
		if err := a.sendReset(email); err != nil {
			log.Print("password reset delivery failed")
		}
	}()
	return true
}

func (a *accounts) resetHash(email, code string) []byte { return a.hash("reset\x00"+email, code) }
func (a *accounts) sendReset(email string) error {
	code, e := newCode()
	if e != nil {
		return e
	}
	hash := a.resetHash(email, code)
	res, e := a.db.Exec(`UPDATE accounts SET reset_hash=$2,reset_sent=now(),reset_attempts=0
 WHERE email=$1 AND active AND verified AND password_hash IS NOT NULL
 AND (reset_sent IS NULL OR reset_sent < now()-interval '1 minute')`, email, hash)
	if e != nil {
		return e
	}
	n, e := res.RowsAffected()
	if e != nil || n == 0 {
		return e
	}
	if e = sendMail(email, code, "password reset"); e != nil {
		_, _ = a.db.Exec("UPDATE accounts SET reset_hash=NULL WHERE email=$1 AND reset_hash=$2", email, hash)
	}
	return e
}
func (a *accounts) reset(in loginInput) error {
	if in.Email == "" || len(in.Code) != 8 {
		return denied
	}
	tx, e := a.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var hash []byte
	var sent time.Time
	if e = tx.QueryRow(`SELECT reset_hash,reset_sent FROM accounts WHERE email=$1 AND active AND verified
 AND reset_hash IS NOT NULL AND reset_attempts<5 FOR UPDATE`, in.Email).Scan(&hash, &sent); e != nil {
		return e
	}
	if time.Since(sent) >= 5*time.Minute {
		return denied
	}
	if !hmac.Equal(hash, a.resetHash(in.Email, in.Code)) {
		if _, e = tx.Exec("UPDATE accounts SET reset_attempts=reset_attempts+1 WHERE email=$1", in.Email); e != nil {
			return e
		}
		if e = tx.Commit(); e != nil {
			return e
		}
		return denied
	}
	password, e := passwordHash(in.NewPassword)
	if e != nil {
		return e
	}
	if _, e = tx.Exec(`UPDATE accounts SET password_hash=$2,reset_hash=NULL,reset_attempts=0,
 code=NULL,sent=NULL,failures=0,blocked_until=NULL WHERE email=$1`, in.Email, password); e != nil {
		return e
	}
	if _, e = tx.Exec("DELETE FROM credentials WHERE email=$1", in.Email); e != nil {
		return e
	}
	return tx.Commit()
}
