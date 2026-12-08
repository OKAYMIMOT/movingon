export default function Home() {
  return (
    <main className="mo-landing">
      <div className="mo-landing-pill">
        <span className="mo-pulse-dot" />
        MOVINGON · EARTH &amp; OCEAN FIELD STATION
      </div>
      <h1>
        Clear a home.
        <br />
        Restore the ocean.
      </h1>
      <p className="mo-landing-intro">
        Turn the mundane work of sorting, scanning, and clearing out a space
        into a live conservation mission. Every item you scan, divert from
        landfill, or sell helps fund Earth &amp; Ocean nonprofits.
      </p>
      <div className="mo-landing-actions">
        <a className="mo-landing-cta" href="/portal">
          Launch Field Station →
        </a>
      </div>

      <div className="mo-landing-grid">
        <div className="mo-landing-card">
          <div className="mo-landing-card-kicker">01 · Sonar Scan</div>
          <h3>Point, Sweep &amp; Catalog</h3>
          <p>
            Bioluminescent live AI viewfinder locks onto items in real time,
            auto-crops studio cutouts, and tracks your scan streak.
          </p>
        </div>
        <div className="mo-landing-card">
          <div className="mo-landing-card-kicker">02 · Live Impact</div>
          <h3>Watch Landfill Shrink</h3>
          <p>
            See real-time lbs diverted, CO₂ prevented, and how your resale
            proceeds translate into ocean plastic removal or reef restoration.
          </p>
        </div>
        <div className="mo-landing-card">
          <div className="mo-landing-card-kicker">03 · Nonprofit Ready</div>
          <h3>Built for Earth &amp; Ocean</h3>
          <p>
            Designed to be gifted or licensed to conservation nonprofits,
            turning everyday decluttering into measurable planetary funding.
          </p>
        </div>
      </div>
    </main>
  );
}
