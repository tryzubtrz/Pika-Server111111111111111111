export default function Slide4Features() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-40" />
      <div className="absolute inset-0 bg-gradient-to-br from-bg via-bg to-[#1a1f2e]" />
      <div className="absolute top-0 left-0 w-[30vw] h-[40vh] bg-primary opacity-5 blur-[6vw]" />

      <div className="relative z-10 h-full flex flex-col justify-center px-[8vw]">
        <p
          className="font-display text-primary uppercase tracking-widest mb-[2vh]"
          style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
        >
          Key Features
        </p>
        <div className="w-[6vw] h-[0.35vh] bg-primary mb-[5vh]" />

        <div className="grid grid-cols-2 gap-x-[6vw] gap-y-[4vh]">
          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                TON + TRON payments
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                On-chain USDT, auto-confirmed
              </p>
            </div>
          </div>

          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                8 languages
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Full i18n with persistent locale
              </p>
            </div>
          </div>

          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                Referral rewards
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Cash % of friend purchases
              </p>
            </div>
          </div>

          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                Telegram bot
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Guide, support, sub-admin login
              </p>
            </div>
          </div>

          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                Admin panel
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Products, locations, placements, broadcasts
              </p>
            </div>
          </div>

          <div className="flex items-start gap-[2vw]">
            <div className="w-[0.5vw] h-[0.5vw] rounded-full bg-primary shrink-0 mt-[1.5vh]" />
            <div>
              <p
                className="font-display font-bold text-text leading-tight"
                style={{ fontSize: "3vw" }}
              >
                Internal wallet
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Top-up, spend, withdraw balance
              </p>
            </div>
          </div>
        </div>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        04 / 06
      </div>
    </div>
  );
}
