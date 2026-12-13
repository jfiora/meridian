import logo from "../../../../brand/logo/svg/meridian-horizontal-dark.svg";
import { LANDING_COPY } from "../../content/landingCopy.ts";
import { APP_URL, NAV_LINKS } from "../../content/landingData.ts";

function SiteNav() {
  return (
    <nav className="nav" aria-label="Page">
      {NAV_LINKS.map((link) => (
        <a
          key={link.href}
          href={link.href}
          {...(link.external ? { target: "_blank", rel: "noreferrer" } : {})}
        >
          {link.label}
        </a>
      ))}
      <a className="button" href={APP_URL}>
        {LANDING_COPY.hero.primaryCta}
      </a>
    </nav>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-bar">
        <a className="logo" href="#content">
          <img src={logo} alt="Meridian" />
        </a>
        <SiteNav />
      </div>
    </header>
  );
}
