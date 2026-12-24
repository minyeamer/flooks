package main

import (
	"crypto/tls"
	"fmt"
	"net"
	"net/smtp"
	"os"
	"time"
)

func sendCode(email, code string) error {
	return sendMail(email, code, "login")
}
func sendMail(email, code, purpose string) error {
	return deliver(email, "Flooks "+purpose+" code", code+"\r\nValid for 5 minutes.")
}
func deliver(email, subject, body string) error {
	host, port, from := os.Getenv("SMTP_HOST"), os.Getenv("SMTP_PORT"), address(os.Getenv("SMTP_FROM"))
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, port), 5*time.Second)
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(12 * time.Second))
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	defer c.Close()
	if host != "mailpit" || port != "1025" || os.Getenv("FLOOKS_DEV_MAIL") != "1" {
		if err = c.StartTLS(&tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}); err != nil {
			return err
		}
		if user := os.Getenv("SMTP_USER"); user != "" {
			if err = c.Auth(smtp.PlainAuth("", user, os.Getenv("SMTP_PASSWORD"), host)); err != nil {
				return err
			}
		}
	}
	if err = c.Mail(from); err != nil {
		return err
	}
	if err = c.Rcpt(email); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(w, "From: %s\r\nTo: %s\r\nSubject: %s\r\n\r\n%s\r\n", from, email, subject, body); err != nil {
		return err
	}
	return w.Close()
}
