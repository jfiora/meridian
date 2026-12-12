// The investor's wallet: one Ed25519 key, created on the phone and kept in the
// iOS keychain behind Face ID (expo-secure-store with requireAuthentication).
// The key never leaves the phone: the server builds each transaction, the
// phone signs its hash here, and the server attaches the signature.
//
// The address is a preprod enterprise address (no staking part) of that key.
// In a desktop browser preview there is no keychain: the key sits in
// localStorage, which is fine for test money only.

import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { bech32 } from "@scure/base";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const KEY = "meridian.key";
const ADDRESS = "meridian.address";

const web = Platform.OS === "web";
// Expo Go has no Face ID permission of its own: keep the key without it there.
const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const faceId = () => !web && !expoGo && SecureStore.canUseBiometricAuthentication();

async function put(name: string, value: string, locked: boolean) {
  if (web) return localStorage.setItem(name, value);
  await SecureStore.setItemAsync(name, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    ...(locked && faceId() ? { requireAuthentication: true, authenticationPrompt: "Protect your wallet with Face ID" } : {}),
  });
}

async function get(name: string, prompt?: string) {
  if (web) return localStorage.getItem(name);
  return SecureStore.getItemAsync(name, prompt && faceId() ? { requireAuthentication: true, authenticationPrompt: prompt } : {});
}

/** Preprod enterprise address of a public key: header 0x60 + blake2b-224(key). */
export function addressOf(publicKey: Uint8Array) {
  const bytes = new Uint8Array(29);
  bytes[0] = 0x60;
  bytes.set(blake2b(publicKey, { dkLen: 28 }), 1);
  return bech32.encode("addr_test", bech32.toWords(bytes), 1023);
}

/** The address of the wallet on this phone, if there is one. Needs no Face ID. */
export const savedAddress = () => get(ADDRESS);

/** Makes a new key, stores it behind Face ID, and returns its address. */
export async function createWallet() {
  const secret = getRandomBytes(32);
  const address = addressOf(ed25519.getPublicKey(secret));
  await put(KEY, bytesToHex(secret), true);
  await put(ADDRESS, address, false);
  return address;
}

export class Cancelled extends Error {}

/**
 * Signs transaction hashes with one Face ID check. Throws `Cancelled` when the
 * user dismisses Face ID.
 */
export async function sign(txHashes: string[], prompt: string) {
  let hex: string | null;
  try {
    hex = await get(KEY, prompt);
  } catch {
    throw new Cancelled("Face ID was cancelled.");
  }
  if (!hex) throw new Error("This phone has no Meridian wallet.");
  const secret = hexToBytes(hex);
  const vkey = bytesToHex(ed25519.getPublicKey(secret));
  return txHashes.map((h) => ({ vkey, signature: bytesToHex(ed25519.sign(hexToBytes(h), secret)) }));
}

/** Removes the wallet from this phone. Money stays on-chain, but without the key it cannot be moved. */
export async function forgetWallet() {
  if (web) return [KEY, ADDRESS].forEach((k) => localStorage.removeItem(k));
  await SecureStore.deleteItemAsync(KEY);
  await SecureStore.deleteItemAsync(ADDRESS);
}
