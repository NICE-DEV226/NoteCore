package bindings

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// Les fichiers de testdata viennent de vrais appels à ssh-keygen, avec des
// clés jetables.
func TestVerifySignature(t *testing.T) {
	read := func(name string) []byte {
		t.Helper()
		b, err := os.ReadFile(filepath.Join("testdata", name))
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	key, sums, sig := string(read("test_key.pub")), read("SHA256SUMS"), read("SHA256SUMS.sig")
	if err := verifySignature(key, sums, sig); err != nil {
		t.Fatalf("signature valide refusée : %v", err)
	}
	refused := []struct {
		name    string
		key     string
		sums    []byte
		armored []byte
	}{
		{"empreintes modifiées", key, bytes.Replace(sums, []byte("aaa111"), []byte("bbb222"), 1), sig},
		{"signée par une autre clé", key, sums, read("autre_cle.sig")},
		{"signée pour un autre usage", key, sums, read("autre_usage.sig")},
		{"signature vide", key, sums, nil},
		{"signature tronquée", key, sums, sig[:len(sig)/2]},
		{"aucune clé dans l'application", "", sums, sig},
		{"clé illisible", "ssh-ed25519 AAAA", sums, sig},
	}
	for _, c := range refused {
		if verifySignature(c.key, c.sums, c.armored) == nil {
			t.Errorf("%s : acceptée", c.name)
		}
	}
}

func TestSignedChecksum(t *testing.T) {
	server := httptest.NewServer(http.FileServer(http.Dir("testdata")))
	defer server.Close()
	key, err := os.ReadFile("testdata/test_key.pub")
	if err != nil {
		t.Fatal(err)
	}
	previous := releaseKey
	defer func() { releaseKey = previous }()
	releaseKey = string(key)

	const asset = "notecore-v0.8.0-linux-x64.tar.gz"
	release := func(files map[string]string) ghRelease {
		var rel ghRelease
		for name, file := range files {
			rel = appendAsset(rel, name, server.URL+"/"+file)
		}
		return rel
	}
	signed := release(map[string]string{"SHA256SUMS": "SHA256SUMS", "SHA256SUMS.sig": "SHA256SUMS.sig"})
	if got, err := signedChecksum(context.Background(), signed, asset); err != nil || got != "aaa111" {
		t.Fatalf("version signée : %q, %v", got, err)
	}
	if _, err := signedChecksum(context.Background(), signed, "autre.zip"); err == nil {
		t.Error("artefact absent des empreintes signées : accepté")
	}
	unsigned := release(map[string]string{"SHA256SUMS": "SHA256SUMS"})
	if _, err := signedChecksum(context.Background(), unsigned, asset); !errors.Is(err, errUntrusted) {
		t.Errorf("version non signée : %v", err)
	}
	forged := release(map[string]string{"SHA256SUMS": "SHA256SUMS", "SHA256SUMS.sig": "autre_cle.sig"})
	if _, err := signedChecksum(context.Background(), forged, asset); !errors.Is(err, errUntrusted) {
		t.Errorf("signature d'une autre clé : %v", err)
	}
	// Sans clé dans l'application, la version n'est pas suspecte pour autant.
	releaseKey = ""
	if _, err := signedChecksum(context.Background(), signed, asset); err == nil || errors.Is(err, errUntrusted) {
		t.Errorf("application sans clé : %v", err)
	}
}
