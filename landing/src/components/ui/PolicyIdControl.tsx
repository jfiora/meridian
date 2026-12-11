import { useCopyFeedback } from "../../hooks/useCopyFeedback.ts";
import { formatShortPolicyId } from "../../utils/clipboard.ts";

interface PolicyIdControlProps {
  policyId: string;
}

export function PolicyIdControl({ policyId }: PolicyIdControlProps) {
  const { copied, copy } = useCopyFeedback(policyId);
  const shortId = formatShortPolicyId(policyId);

  return (
    <span className="policy-inline">
      <code className="policy-id font-mono" title={policyId}>
        <span className="policy-id-full">{policyId}</span>
        <span className="policy-id-short" aria-hidden="true">
          {shortId}
        </span>
      </code>
      <button
        type="button"
        className="copy-button font-mono"
        onClick={copy}
        aria-label={copied ? "Policy ID copied" : `Copy Policy ID ${policyId}`}
      >
        {copied ? "Copied ✓" : "Copy"}
      </button>
    </span>
  );
}
