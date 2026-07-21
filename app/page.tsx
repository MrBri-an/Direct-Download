import { LinkAnalyzer } from "@/components/link-analyzer";
import Link from "next/link";
import { connection } from "next/server";

export default async function Home() {
  await connection();
  return (
    <div className="page-shell">
      <header className="site-header" aria-label="Product header">
        <a className="brand focus-ring" href="#main-content" aria-label="Permitted Media home">
          <span className="brand-mark" aria-hidden="true">P</span>
          <span>Permitted Media</span>
        </a>
        <span className="phase-badge">NASA media resolver</span>
      </header>

      <main id="main-content" className="main-content">
        <section className="hero" aria-labelledby="page-title">
          <p className="eyebrow">Private by design · Direct to your device</p>
          <h1 id="page-title">Save permitted media, simply.</h1>
          <p className="intro">
            A lightweight tool designed to help you download media you are allowed to
            access, directly to your device.
          </p>
        </section>

        <LinkAnalyzer />

        <section className="notice-grid" aria-label="Important information">
          <article className="notice-card">
            <span className="notice-icon" aria-hidden="true">◇</span>
            <div>
              <h2>Privacy first</h2>
              <p>
                This application does not intentionally persist pasted links, media, or
                download history.
              </p>
            </div>
          </article>
          <article className="notice-card">
            <span className="notice-icon" aria-hidden="true">✓</span>
            <div>
              <h2>Authorized use only</h2>
              <p>
                Submit only media you own or have explicit permission to download.
              </p>
            </div>
          </article>
        </section>

        <section className="usage-notice" aria-labelledby="nasa-usage-title">
          <h2 id="nasa-usage-title">NASA media usage</h2>
          <p>
            Acknowledge NASA as the source. Some NASA-hosted material has separate
            third-party restrictions; the resolver rejects records identified as
            third-party copyrighted. You remain responsible for following NASA&apos;s{" "}
            <a
              className="focus-ring"
              href="https://www.nasa.gov/nasa-brand-center/images-and-media/"
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              official media usage guidelines (opens in a new tab)
            </a>.
          </p>
        </section>
      </main>

      <footer>
        <p>Permitted Media · Stateless by design</p>
        <p><Link className="focus-ring" href="/privacy">Privacy</Link> · Media transfers directly from NASA.</p>
      </footer>
    </div>
  );
}
