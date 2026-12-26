#!/usr/bin/env bash
# Signs an Android bundle with the owner's upload key, using Java's own tools. The key comes in through the environment
# (KEYSTORE is the key file as base64 text), is written to a private temporary folder, and is removed at the end.
#   bash scripts/release/sign-bundle.sh <bundle.aab>
set -euo pipefail
bundle=$1
: "${KEYSTORE:?}" "${KEYSTORE_PASSWORD:?}" "${KEY_ALIAS:?}" "${KEY_PASSWORD:?}"
export KEYSTORE_PASSWORD KEY_PASSWORD
umask 077
work=$(mktemp -d)
trap 'rm -f "$work/upload.keystore" "$work/said"; rmdir "$work"' EXIT
printf '%s' "$KEYSTORE" | tr -d ' \r\n' | base64 -d > "$work/upload.keystore"
jarsigner -keystore "$work/upload.keystore" -storepass:env KEYSTORE_PASSWORD -keypass:env KEY_PASSWORD \
  -sigalg SHA256withRSA -digestalg SHA-256 "$bundle" "$KEY_ALIAS" > "$work/said" \
  || { grep -i 'error' "$work/said" || true; echo "The bundle could not be signed. Check the key file, its name and both passwords."; exit 1; }
# "jar verified" is said even for a bundle with no signature at all, so look for the key's own mark as well.
checked=$(jarsigner -verify "$bundle")
case "$checked" in *"jar verified"*) ;; *) echo "The bundle did not check out after signing."; exit 1 ;; esac
unzip -l "$bundle" | grep -qE 'META-INF/[^/]+\.(RSA|EC|DSA)$' || { echo "The bundle has no signature in it."; exit 1; }
echo "Signed."
