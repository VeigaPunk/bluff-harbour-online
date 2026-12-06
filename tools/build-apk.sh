#!/bin/sh
# Builds the signed release APK of Bluff Harbour from the checkout this script sits in, then prints its path,
# size, sha256 and the signing certificate's SHA-256 fingerprint.
#
# Signing: ~/.config/bluff-harbour/signing.properties (storeFile, storePassword, keyAlias, keyPassword; storeFile
# relative to the properties file), or the file named by $BLUFF_HARBOUR_SIGNING. When neither exists, a new
# RSA 4096 keystore and properties file are created in ~/.config/bluff-harbour/ with a random password that is
# never printed. Back up that directory: updates to an installed app must be signed with the same key.
#
# Needs: JDK 17+ (JAVA_HOME, default /usr/lib/jvm/java-21-openjdk), Android SDK with platform 36 and build-tools
# (ANDROID_HOME, default ~/Android/Sdk), git.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)

: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
export ANDROID_HOME
if [ -z "${JAVA_HOME:-}" ] && [ -d /usr/lib/jvm/java-21-openjdk ]; then JAVA_HOME=/usr/lib/jvm/java-21-openjdk; fi
[ -n "${JAVA_HOME:-}" ] && export JAVA_HOME && PATH="$JAVA_HOME/bin:$PATH"
[ -d "$ANDROID_HOME/platforms/android-36" ] || { echo "Android SDK platform 36 not found under $ANDROID_HOME" >&2; exit 1; }
# shellcheck disable=SC2012 # build-tools directories are version numbers
bt=$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -n 1)
[ -x "$bt/apksigner" ] || { echo "Android build-tools (apksigner) not found under $ANDROID_HOME/build-tools" >&2; exit 1; }

props=${BLUFF_HARBOUR_SIGNING:-$HOME/.config/bluff-harbour/signing.properties}
if [ ! -f "$props" ]; then
  if [ -n "${BLUFF_HARBOUR_SIGNING:-}" ]; then
    echo "BLUFF_HARBOUR_SIGNING points at $props, which does not exist" >&2; exit 1
  fi
  dir=$(dirname "$props")
  store="$dir/bluff-harbour-release.jks"
  [ -e "$store" ] && { echo "$store exists but $props does not; restore the properties file instead of making a new key" >&2; exit 1; }
  echo "No signing key yet: creating $store (RSA 4096, 30 years)"
  mkdir -p "$dir" && chmod 700 "$dir"
  old_umask=$(umask); umask 077
  BH_STORE_PASS=$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n')
  export BH_STORE_PASS
  keytool -genkeypair -keystore "$store" -storetype PKCS12 -alias bluff-harbour \
    -keyalg RSA -keysize 4096 -validity 10957 -dname "CN=Bluff Harbour, O=veigapunk" \
    -storepass:env BH_STORE_PASS -keypass:env BH_STORE_PASS >/dev/null 2>&1 \
    || { unset BH_STORE_PASS; rm -f "$store"; echo "keytool could not create the keystore" >&2; exit 1; }
  printf 'storeFile=bluff-harbour-release.jks\nstorePassword=%s\nkeyAlias=bluff-harbour\nkeyPassword=%s\n' \
    "$BH_STORE_PASS" "$BH_STORE_PASS" > "$props"
  unset BH_STORE_PASS
  chmod 600 "$props" "$store"
  umask "$old_umask"
  echo "Created $props. Back up $dir: without it no update to the installed app can be signed."
fi
export BLUFF_HARBOUR_SIGNING="$props"

cd "$root/android"
./gradlew --no-daemon --console=plain -q clean :app:assembleRelease

apk="$root/android/app/build/outputs/apk/release/app-release.apk"
[ -f "$apk" ] || { echo "release APK not produced at $apk" >&2; exit 1; }
"$bt/apksigner" verify --min-sdk-version 26 "$apk"
version=$("$bt/aapt2" dump badging "$apk" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p")
out="$root/android/app/build/outputs/apk/release/bluff-harbour-$version.apk"
cp "$apk" "$out"

echo "APK:         $out"
echo "Size:        $(wc -c < "$out") bytes"
echo "SHA-256:     $(sha256sum "$out" | cut -d' ' -f1)"
echo "Certificate: $("$bt/apksigner" verify --print-certs "$out" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')"
