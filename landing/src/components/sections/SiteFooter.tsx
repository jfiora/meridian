import logo from "../../../../brand/logo/svg/meridian-horizontal-dark.svg";
import { LANDING_COPY } from "../../content/landingCopy.ts";
import { FOOTER_COLUMNS, NOTE_POLICY, type FooterColumnData } from "../../content/landingData.ts";
import { externalLinkProps } from "../../utils/links.ts";
import { PolicyIdControl } from "../ui/PolicyIdControl.tsx";

function FooterLinkColumn({ column }: { column: FooterColumnData }) {
  return (
    <div>
      <p className="eyebrow font-mono">{column.heading}</p>
      {column.links.map((link) => (
        <a key={link.label} href={link.href} {...externalLinkProps(link.external)}>
          {link.label}
        </a>
      ))}
    </div>
  );
}

function FooterNetworkBar() {
  return (
    <div className="footer-network">
      <span className="footer-network-label">Running on Cardano Preprod · Note Policy:</span>
      <PolicyIdControl policyId={NOTE_POLICY} />
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-bar">
        <img src={logo} alt="Meridian" />
        <p className="footer-tagline">{LANDING_COPY.footer.tagline}</p>
        <div className="footer-grid">
          {FOOTER_COLUMNS.map((column) => (
            <FooterLinkColumn key={column.heading} column={column} />
          ))}
        </div>
        <FooterNetworkBar />
        <p className="fine-on-dark">{LANDING_COPY.footer.disclaimer}</p>
      </div>
    </footer>
  );
}
