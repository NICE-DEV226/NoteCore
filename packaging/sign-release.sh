#!/usr/bin/env bash
# Signe une version puis la publie. À lancer par le mainteneur, sur son
# ordinateur : la clé privée ne doit jamais aller sur GitHub.
#
#   packaging/sign-release.sh v0.8.0
#
# Clé : ~/.ssh/notecore-release, ou NOTECORE_RELEASE_KEY. Voir
# docs/procedure-build.md, « Signer et publier une version ».
set -euo pipefail

tag="${1:?usage : packaging/sign-release.sh vX.Y.Z}"
key="${NOTECORE_RELEASE_KEY:-$HOME/.ssh/notecore-release}"
root="$(cd "$(dirname "$0")/.." && pwd)"
public="$root/backend/internal/bindings/release_key.pub"
namespace=notecore-release

test -f "$key" || { echo "Clé privée introuvable : $key" >&2; exit 1; }
test -s "$public" || { echo "Clé publique absente : $public" >&2; exit 1; }

dir="$(mktemp -d)"
trap 'rm -rf "${dir:?}"' EXIT

gh release download "$tag" --dir "$dir"
(cd "$dir" && sha256sum --check --strict SHA256SUMS)

rm -f "$dir/SHA256SUMS.sig" # signature précédente, si on recommence
ssh-keygen -Y sign -f "$key" -n "$namespace" "$dir/SHA256SUMS"
# La clé utilisée doit être celle que l'application connaît : sinon, plus
# personne ne pourrait se mettre à jour.
echo "notecore $(cat "$public")" > "$dir/signers"
ssh-keygen -Y verify -f "$dir/signers" -I notecore -n "$namespace" \
  -s "$dir/SHA256SUMS.sig" < "$dir/SHA256SUMS"

gh release upload "$tag" "$dir/SHA256SUMS.sig" --clobber
gh release edit "$tag" --draft=false
echo "$tag est signée et publiée."
