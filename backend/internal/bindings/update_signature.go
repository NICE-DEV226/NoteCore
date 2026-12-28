package bindings

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha512"
	_ "embed"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
)

// Signature des versions publiées. L'empreinte SHA-256 vient de la même
// release que le binaire : à elle seule, elle ne protège pas d'un compte
// GitHub volé. SHA256SUMS est donc signé hors ligne, avec une clé qui ne
// quitte jamais l'ordinateur du mainteneur (packaging/sign-release.sh).
//
// Format : signature SSH (`ssh-keygen -Y sign`), clé Ed25519.

// releaseKey est la clé publique du mainteneur. Vide, aucune mise à jour ne
// peut être vérifiée, donc aucune n'est installée.
//
//go:embed release_key.pub
var releaseKey string

// signatureNamespace évite qu'une signature faite pour un autre usage avec la
// même clé soit acceptée ici.
const signatureNamespace = "notecore-release"

// errUntrusted : la version publiée n'est pas signée par le mainteneur.
var (
	errUntrusted    = errors.New("n'installez pas cette version, même à la main")
	errBadSignature = fmt.Errorf("la signature de la version n'est pas valable : %w", errUntrusted)
	errUnsigned     = fmt.Errorf("la version publiée n'est pas signée : %w", errUntrusted)
)

// verifySignature contrôle que `armored` signe `message` avec la clé
// `publicKey` (ligne « ssh-ed25519 AAAA… »).
func verifySignature(publicKey string, message, armored []byte) error {
	fields := strings.Fields(publicKey)
	if len(fields) < 2 || fields[0] != "ssh-ed25519" {
		return errors.New("clé de signature absente de cette version de NoteCore")
	}
	trusted, err := base64.StdEncoding.DecodeString(fields[1])
	if err != nil {
		return errors.New("clé de signature illisible")
	}
	keyFields, ok := sshStrings(trusted, 2)
	if !ok || len(keyFields[1]) != ed25519.PublicKeySize {
		return errors.New("clé de signature illisible")
	}

	block, _ := pem.Decode(armored)
	if block == nil || block.Type != "SSH SIGNATURE" {
		return errBadSignature
	}
	const header = "SSHSIG\x00\x00\x00\x01"
	body, ok := bytes.CutPrefix(block.Bytes, []byte(header))
	if !ok {
		return errBadSignature
	}
	// Clé, espace de noms, réservé, algorithme d'empreinte, signature.
	parts, ok := sshStrings(body, 5)
	if !ok || !bytes.Equal(parts[0], trusted) ||
		string(parts[1]) != signatureNamespace || string(parts[3]) != "sha512" {
		return errBadSignature
	}
	sig, ok := sshStrings(parts[4], 2)
	if !ok || string(sig[0]) != "ssh-ed25519" {
		return errBadSignature
	}

	digest := sha512.Sum512(message)
	signed := []byte("SSHSIG")
	for _, field := range [][]byte{parts[1], parts[2], parts[3], digest[:]} {
		signed = binary.BigEndian.AppendUint32(signed, uint32(len(field)))
		signed = append(signed, field...)
	}
	if !ed25519.Verify(ed25519.PublicKey(keyFields[1]), signed, sig[1]) {
		return errBadSignature
	}
	return nil
}

// sshStrings lit exactement n champs « longueur sur 4 octets, contenu ».
func sshStrings(b []byte, n int) ([][]byte, bool) {
	out := make([][]byte, 0, n)
	for range n {
		if len(b) < 4 {
			return nil, false
		}
		size := uint64(binary.BigEndian.Uint32(b))
		if size > uint64(len(b)-4) {
			return nil, false
		}
		out = append(out, b[4:4+size])
		b = b[4+size:]
	}
	return out, len(b) == 0
}
