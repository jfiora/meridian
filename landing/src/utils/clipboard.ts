async function copyWithClipboardApi(value: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function createHiddenCopyTextarea(value: string): HTMLTextAreaElement {
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  return textarea;
}

function copyWithExecCommand(value: string): boolean {
  const textarea = createHiddenCopyTextarea(value);
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
}

export async function copyText(value: string): Promise<boolean> {
  if (await copyWithClipboardApi(value)) return true;
  return copyWithExecCommand(value);
}

export function formatShortPolicyId(policyId: string): string {
  return `${policyId.slice(0, 8)}...${policyId.slice(-7)}`;
}
