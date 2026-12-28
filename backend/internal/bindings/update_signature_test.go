package bindings

import (
	"bytes"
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
