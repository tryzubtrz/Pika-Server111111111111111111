export default function Slide3HowItWorks() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-40" />
      <div className="absolute inset-0 bg-gradient-to-bl from-[#1a1f2e] via-bg to-bg" />
      <div className="absolute bottom-0 right-0 w-[35vw] h-[40vh] bg-primary opacity-5 blur-[7vw]" />

      <div className="relative z-10 h-full flex flex-col justify-center px-[8vw]">
        <p
          className="font-display text-primary uppercase tracking-widest mb-[2vh]"
          style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
        >
          How It Works
        </p>
        <div className="w-[6vw] h-[0.35vh] bg-primary mb-[5vh]" />

        <div className="grid grid-cols-4 gap-[3vw]">
          <div className="flex flex-col gap-[2vh]">
            <div
              className="font-display font-black text-primary leading-none"
              style={{ fontSize: "8vw" }}
            >
              1
            </div>
            <div className="w-full h-[0.25vh] bg-primary opacity-30" />
            <p
              className="font-body text-text leading-snug"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              Spot a drop in the catalog
            </p>
          </div>

          <div className="flex flex-col gap-[2vh]">
            <div
              className="font-display font-black text-primary leading-none"
              style={{ fontSize: "8vw" }}
            >
              2
            </div>
            <div className="w-full h-[0.25vh] bg-primary opacity-30" />
            <p
              className="font-body text-text leading-snug"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              Pay to reveal the hidden location
            </p>
          </div>

          <div className="flex flex-col gap-[2vh]">
            <div
              className="font-display font-black text-primary leading-none"
              style={{ fontSize: "8vw" }}
            >
              3
            </div>
            <div className="w-full h-[0.25vh] bg-primary opacity-30" />
            <p
              className="font-body text-text leading-snug"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              Go find it — real address, real city
            </p>
          </div>

          <div className="flex flex-col gap-[2vh]">
            <div
              className="font-display font-black text-primary leading-none"
              style={{ fontSize: "8vw" }}
            >
              4
            </div>
            <div className="w-full h-[0.25vh] bg-primary opacity-30" />
            <p
              className="font-body text-text leading-snug"
              style={{ fontSize: "3vw", textWrap: "pretty" }}
            >
              Pick it up before someone else does
            </p>
          </div>
        </div>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        03 / 06
      </div>
    </div>
  );
}
