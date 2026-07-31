export default function Slide6Closing() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-60" />
      <div className="absolute inset-0 bg-gradient-to-br from-bg via-bg to-[#1a1f2e]" />

      <div className="absolute bottom-0 right-0 w-[50vw] h-[50vh] bg-primary opacity-8 blur-[10vw] rounded-full" />
      <div className="absolute top-0 left-0 w-[25vw] h-[25vh] bg-primary opacity-5 blur-[6vw] rounded-full" />

      <div className="absolute top-[6vh] left-[8vw] w-[2vw] h-[0.3vh] bg-primary" />
      <div className="absolute top-[6vh] right-[8vw] w-[12vw] h-[12vw] rounded-full border border-primary opacity-10" />
      <div className="absolute top-[8vh] right-[10vw] w-[7vw] h-[7vw] rounded-full border border-primary opacity-15" />

      <div className="relative z-10 h-full flex flex-col justify-center items-center text-center px-[10vw]">
        <p
          className="font-display text-primary uppercase tracking-widest mb-[3vh]"
          style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
        >
          Built for Fans
        </p>
        <div className="w-[6vw] h-[0.35vh] bg-primary mb-[5vh] mx-auto" />

        <h2
          className="font-display font-black text-text tracking-tight leading-tight mb-[4vh]"
          style={{ fontSize: "6.5vw", textWrap: "balance" }}
        >
          Mystery. Location. Community.
        </h2>

        <p
          className="font-body text-muted max-w-[50vw] leading-relaxed"
          style={{ fontSize: "3.2vw", textWrap: "pretty" }}
        >
          PikaDrop turns merch into a city-wide game.
        </p>

        <div className="mt-[6vh] flex items-center gap-[2vw]">
          <div className="w-[3vw] h-[0.25vh] bg-primary opacity-60" />
          <p
            className="font-display font-black text-primary tracking-tighter"
            style={{ fontSize: "4vw" }}
          >
            Pika<span className="text-text">Drop</span>
          </p>
          <div className="w-[3vw] h-[0.25vh] bg-primary opacity-60" />
        </div>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        06 / 06
      </div>
    </div>
  );
}
