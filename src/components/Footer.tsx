export function Footer() {
  return (
    <footer className="footer">
      <p>
        Voice engine:{" "}
        <a href="https://github.com/jamesondh/chimera-vocal-synth" target="_blank" rel="noreferrer">
          CHIMERA
        </a>{" "}
        by Jameson Hodge (MIT License), loaded through{" "}
        <a href="https://github.com/gwendall/chimera-kit" target="_blank" rel="noreferrer">
          chimera-kit
        </a>{" "}
        (MIT License). Pronunciation uses the CMU Pronouncing Dictionary © Carnegie Mellon University (BSD-style
        license).
      </p>
      <p>
        Chimera Voice Lab is an independent, unofficial project: not made by or affiliated with the CHIMERA or
        chimera-kit authors. Its own code is MIT licensed;{" "}
        <a href="https://github.com/fowo414-maker/chimera-voice-lab" target="_blank" rel="noreferrer">
          source
        </a>
        .
      </p>
      <p>
        All synthesis runs locally in your browser via WebAssembly: no text or audio leaves this page.
      </p>
    </footer>
  );
}
