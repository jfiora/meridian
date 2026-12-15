// USDC on Ethereum to USDCx on Cardano through Circle's xReserve: USDC is
// deposited in Circle's contract and USDCx is minted to the Cardano address.
// Testnets only (Sepolia to preprod), like the rest of Meridian.
// https://developers.circle.com/xreserve
import { bech32 } from "@scure/base";
import { createPublicClient, createWalletClient, encodeFunctionData, type Hex, http, keccak256, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

export const XRESERVE: Hex = "0x008888878f94C0d87defdf0B07f46B93C1934442";
export const USDC: Hex = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
export const CARDANO_DOMAIN = 10004;
/** USDCx on Cardano preprod: policy id + "USDCx". */
export const USDCX = "31dde3db98ad05feb688d4dbb146b3b6054e1246cbcef98c79b0bf66" + "5553444378";

const abi = parseAbi([
  "function approve(address spender, uint256 value) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function depositToRemote(uint256 value, uint32 remoteDomain, bytes32 remoteRecipient, address localToken, uint256 maxFee, bytes hookData)",
]);

/** A Cardano address as xReserve takes it: tagged payment credential, and the staking one in hookData. */
export function cardanoRecipient(address: string): { remoteRecipient: Hex; hookData: Hex } {
  if (!address.startsWith("addr_test1")) throw new Error("xReserve is set up for Cardano preprod only.");
  const bytes = bech32.fromWords(bech32.decode(address as `${string}1${string}`, 1000).words);
  const type = bytes[0] >> 4;
  const hex = (from: number) => Buffer.from(bytes.slice(from, from + 28)).toString("hex");
  const base = type <= 3 && bytes.length === 57;
  if (!base && !((type === 6 || type === 7) && bytes.length === 29)) throw new Error("Use a base or enterprise Cardano address.");
  return {
    remoteRecipient: `0x0000000${type & 1 ? 2 : 1}${hex(1)}`,
    hookData: base ? `0x${"00".repeat(66)}0${type & 2 ? 2 : 1}${hex(29)}` : "0x",
  };
}

const account = () => privateKeyToAccount(process.env.TREASURY_EVM_KEY!.trim() as Hex);
const transport = () => http(process.env.SEPOLIA_RPC_URL!.trim());
export const evmReady = () => /^0x[0-9a-f]{64}$/i.test(process.env.TREASURY_EVM_KEY?.trim() ?? "") && !!process.env.SEPOLIA_RPC_URL?.trim();
export const evmAddress = () => account().address;

/** Sends USDC to a Cardano address. `onSigned` gets the hash before the transaction is sent. */
export async function bridgeToCardano(usdcMicro: number, cardanoAddress: string, onSigned: (hash: string) => void) {
  const pub = createPublicClient({ chain: sepolia, transport: transport() });
  const wallet = createWalletClient({ chain: sepolia, transport: transport(), account: account() });
  const value = BigInt(usdcMicro);
  const { remoteRecipient, hookData } = cardanoRecipient(cardanoAddress);
  const owner = account().address;
  if ((await pub.readContract({ address: USDC, abi, functionName: "balanceOf", args: [owner] })) < value) throw new Error("The Ethereum wallet does not hold this USDC yet.");
  if ((await pub.readContract({ address: USDC, abi, functionName: "allowance", args: [owner, XRESERVE] })) < value) {
    const hash = await wallet.writeContract({ address: USDC, abi, functionName: "approve", args: [XRESERVE, value] });
    if ((await pub.waitForTransactionReceipt({ hash })).status !== "success") throw new Error("USDC approval failed.");
  }
  const data = encodeFunctionData({ abi, functionName: "depositToRemote", args: [value, CARDANO_DOMAIN, remoteRecipient, USDC, 0n, hookData] });
  const tx = await wallet.prepareTransactionRequest({ to: XRESERVE, data });
  const signed = await wallet.signTransaction(tx as never);
  onSigned(keccak256(signed));
  await pub.sendRawTransaction({ serializedTransaction: signed });
}

/** "confirmed", "failed", or "unknown" while it is not in a block. */
export async function bridgeStatus(hash: string): Promise<"confirmed" | "failed" | "unknown"> {
  try {
    const r = await createPublicClient({ chain: sepolia, transport: transport() }).getTransactionReceipt({ hash: hash as Hex });
    return r.status === "success" ? "confirmed" : "failed";
  } catch {
    return "unknown";
  }
}
