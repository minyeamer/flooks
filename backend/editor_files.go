package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const journal = ".flooks-rollback"
const additions = "charts/editor.json"

type files map[string][]byte

// SQL까지 해시에 포함하되 브라우저에는 문서와 해시만 보낸다.
func snapshot(root string) (files, string, error) {
	all := files{}
	hash := sha256.New()
	for _, dir := range []string{"datasets", "charts", "dashboards", "reports"} {
		if dir == "reports" {
			if _, e := os.Stat(filepath.Join(root, dir)); os.IsNotExist(e) {
				continue
			}
		}
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				return nil
			}
			if !entry.Type().IsRegular() {
				return fmt.Errorf("unsupported file: %s", path)
			}
			if !strings.HasSuffix(path, ".json") && !strings.HasSuffix(path, ".sql") {
				return nil
			}
			name, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			b, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			all[name] = b
			fmt.Fprintf(hash, "%q:%d:", name, len(b))
			hash.Write(b)
			return nil
		})
		if err != nil {
			return nil, "", err
		}
	}
	return all, fmt.Sprintf("%x", hash.Sum(nil)), nil
}

// 실제 파일에 손대기 전에 전체 구성을 기존 로더로 검증한다.
func (all files) validate() (*Config, error) {
	dir, err := os.MkdirTemp("", "flooks-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	for _, name := range []string{"datasets", "charts", "dashboards", "reports"} {
		if err = os.Mkdir(filepath.Join(dir, name), 0700); err != nil {
			return nil, err
		}
	}
	for k, b := range all {
		path := filepath.Join(dir, k)
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return nil, err
		}
		if err = os.WriteFile(path, b, 0600); err != nil {
			return nil, err
		}
	}
	c, err := load(dir)
	if err != nil {
		return nil, errors.New(strings.ReplaceAll(err.Error(), dir+"/", ""))
	}
	return c, nil
}

func replace(root, name string, b []byte) error {
	path := filepath.Join(root, name)
	tmp, err := os.CreateTemp(filepath.Dir(path), ".flooks-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if info, e := os.Stat(path); e == nil {
		err = tmp.Chmod(info.Mode().Perm())
	}
	if err == nil {
		_, err = tmp.Write(b)
	}
	if err == nil {
		err = tmp.Sync()
	}
	if e := tmp.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// 마지막 파일 교체 전 프로세스가 종료되면 다음 로드에서 모두 복구한다.
func recoverSave(root string) error {
	path := filepath.Join(root, journal)
	info, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errors.New("invalid rollback file")
	}
	if _, _, err = snapshot(root); err != nil {
		return err
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var backup files
	if err = json.Unmarshal(b, &backup); err != nil {
		return err
	}
	for k, v := range backup {
		if v == nil && historyPath.MatchString(k) {
			if _, err = historyFolder(root); err != nil {
				return err
			}
			if err = os.Remove(filepath.Join(root, k)); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
			continue
		}
		dataset := strings.HasPrefix(k, "datasets/")
		doc := dataset || strings.HasPrefix(k, "reports/") || strings.HasPrefix(k, "charts/") || strings.HasPrefix(k, "dashboards/")
		if !fs.ValidPath(k) || !doc || (filepath.Ext(k) != ".json" && !(dataset && filepath.Ext(k) == ".sql")) {
			return errors.New("invalid rollback path")
		}
		if v == nil {
			err = os.Remove(filepath.Join(root, k))
			if errors.Is(err, fs.ErrNotExist) {
				err = nil
			}
		} else {
			err = replace(root, k, v)
		}
		if err != nil {
			return err
		}
	}
	return os.Remove(path)
}

var conflict = errors.New("configuration changed on disk")

func saveFiles(root, revision string, changes files, actor, restored string) error {
	old, current, err := snapshot(root)
	if err != nil {
		return err
	}
	if current != revision {
		return conflict
	}
	if len(changes) == 0 {
		return nil
	}
	for k := range changes {
		if strings.HasPrefix(k, "reports/") {
			dir := filepath.Join(root, "reports")
			if e := os.Mkdir(dir, 0700); e != nil && !os.IsExist(e) {
				return e
			}
			info, e := os.Lstat(dir)
			if e != nil || !info.IsDir() {
				return errors.New("invalid reports directory")
			}
			break
		}
	}
	changes, err = recordChanges(root, old, changes, actor, restored)
	if err != nil {
		return err
	}
	backup := files{}
	for k := range changes {
		backup[k] = old[k]
	}
	b, err := json.Marshal(backup)
	if err != nil {
		return err
	}
	if err = replace(root, journal, b); err != nil {
		return err
	}
	for k, v := range changes {
		if v == nil {
			err = os.Remove(filepath.Join(root, k))
		} else {
			err = replace(root, k, v)
		}
		if err != nil {
			return errors.Join(err, recoverSave(root))
		}
	}
	if err = os.Remove(filepath.Join(root, journal)); err != nil {
		return errors.Join(err, recoverSave(root))
	}
	return nil
}
