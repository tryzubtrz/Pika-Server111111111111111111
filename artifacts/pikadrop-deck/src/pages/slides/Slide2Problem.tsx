export default function Slide2Problem() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-40" />
      <div className="absolute inset-0 bg-gradient-to-tr from-bg via-bg to-[#1a1f2e]" />

      <div className="absolute top-0 right-0 w-[30vw] h-[50vh] bg-primary opacity-5 blur-[6vw]" />

      <div className="relative z-10 h-full flex flex-col justify-center pl-[8vw] pr-[10vw]">
        <p
          className="font-display text-primary uppercase tracking-widest mb-[2vh]"
          style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
        >
          The Problem
        </p>
        <div className="w-[6vw] h-[0.35vh] bg-primary mb-[5vh]" />

        <h2
          className="font-display font-black text-text tracking-tight leading-tight mb-[6vh]"
          style={{ fontSize: "5.5vw", textWrap: "balance" }}
        >
          Merch drops are forgettable.
        </h2>

        <div className="flex flex-col gap-[3.5vh]">
          <div className="flex items-start gap-[2.5vw]">
            <div className="w-[0.4vw] h-[5vh] bg-primary shrink-0 mt-[0.5vh]" />
            <p
              className="font-body text-muted leading-relaxed"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              Same online store, same checkout, no excitement
            </p>
          </div>
          <div className="flex items-start gap-[2.5vw]">
            <div className="w-[0.4vw] h-[5vh] bg-primary shrink-0 mt-[0.5vh]" />
            <p
              className="font-body text-muted leading-relaxed"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              No reason to explore the city
            </p>
          </div>
          <div className="flex items-start gap-[2.5vw]">
            <div className="w-[0.4vw] h-[5vh] bg-primary shrink-0 mt-[0.5vh]" />
            <p
              className="font-body text-muted leading-relaxed"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              No community around the hunt
            </p>
          </div>
        </div>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        02 / 06
      </div>
    </div>
  );
}
