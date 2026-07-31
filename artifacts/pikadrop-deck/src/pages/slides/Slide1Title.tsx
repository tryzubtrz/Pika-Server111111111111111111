export default function Slide1Title() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-60" />
      <div className="absolute inset-0 bg-gradient-to-br from-bg via-bg to-[#1a1f2e]" />

      <div className="absolute top-[8vh] left-[8vw] w-[2vw] h-[0.3vh] bg-primary" />

      <div className="absolute top-[6vh] right-[6vw] w-[12vw] h-[12vw] rounded-full border border-primary opacity-10" />
      <div className="absolute top-[8vh] right-[8vw] w-[7vw] h-[7vw] rounded-full border border-primary opacity-15" />

      <div className="absolute bottom-0 left-0 w-[40vw] h-[40vh] bg-primary opacity-5 blur-[8vw] rounded-full" />

      <div className="relative z-10 flex flex-col justify-center h-full px-[8vw]">
        <p
          className="font-display text-primary uppercase tracking-widest mb-[2vh]"
          style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
        >
          Telegram Mini App
        </p>
        <div className="w-[6vw] h-[0.35vh] bg-primary mb-[4vh]" />
        <h1
          className="font-display font-black text-text tracking-tighter leading-none mb-[4vh]"
          style={{ fontSize: "10vw", textWrap: "balance" }}
        >
          Pika<span className="text-primary">Drop</span>
        </h1>
        <p
          className="font-body text-muted leading-relaxed max-w-[38vw]"
          style={{ fontSize: "3vw", textWrap: "pretty" }}
        >
          Limited mystery merch drops hidden at real city locations.
          Scavenger-hunt commerce on Telegram.
        </p>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        01 / 06
      </div>
    </div>
  );
}
