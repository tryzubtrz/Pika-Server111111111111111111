export default function Slide5TechStack() {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-bg font-body">
      <div className="dot-grid absolute inset-0 opacity-50" />
      <div className="absolute inset-0 bg-gradient-to-tr from-[#1a1f2e] via-bg to-bg" />
      <div className="absolute bottom-0 left-[20vw] w-[40vw] h-[30vh] bg-primary opacity-5 blur-[8vw]" />

      <div className="relative z-10 h-full flex gap-[6vw] items-center px-[8vw]">
        <div className="flex flex-col flex-1">
          <p
            className="font-display text-primary uppercase tracking-widest mb-[2vh]"
            style={{ fontSize: "1.8vw", letterSpacing: "0.3em" }}
          >
            Tech Stack
          </p>
          <div className="w-[6vw] h-[0.35vh] bg-primary mb-[5vh]" />

          <div className="flex flex-col gap-[3vh]">
            <div>
              <p
                className="font-display font-bold text-text"
                style={{ fontSize: "2.8vw" }}
              >
                Frontend
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                React + Vite + Tailwind + TanStack Query
              </p>
            </div>
            <div className="w-full h-[0.15vh] bg-muted opacity-20" />
            <div>
              <p
                className="font-display font-bold text-text"
                style={{ fontSize: "2.8vw" }}
              >
                Backend
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Express 5 + Drizzle ORM + PostgreSQL
              </p>
            </div>
            <div className="w-full h-[0.15vh] bg-muted opacity-20" />
            <div>
              <p
                className="font-display font-bold text-text"
                style={{ fontSize: "2.8vw" }}
              >
                API contract
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                OpenAPI spec → Orval codegen
              </p>
            </div>
            <div className="w-full h-[0.15vh] bg-muted opacity-20" />
            <div>
              <p
                className="font-display font-bold text-text"
                style={{ fontSize: "2.8vw" }}
              >
                Platform
              </p>
              <p
                className="font-body text-muted mt-[0.5vh]"
                style={{ fontSize: "2.5vw" }}
              >
                Telegram Mini App
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-[2.5vh] w-[28vw] shrink-0">
          <div
            className="bg-[#161b27] border border-[#2a3040] rounded-[1vw] px-[2.5vw] py-[2vh] flex flex-col gap-[0.8vh]"
          >
            <p className="font-display text-primary" style={{ fontSize: "2.2vw" }}>
              Node.js 24
            </p>
            <p className="font-body text-muted" style={{ fontSize: "2.2vw" }}>
              TypeScript 5.9
            </p>
          </div>
          <div
            className="bg-[#161b27] border border-[#2a3040] rounded-[1vw] px-[2.5vw] py-[2vh] flex flex-col gap-[0.8vh]"
          >
            <p className="font-display text-primary" style={{ fontSize: "2.2vw" }}>
              pnpm workspaces
            </p>
            <p className="font-body text-muted" style={{ fontSize: "2.2vw" }}>
              Monorepo architecture
            </p>
          </div>
          <div
            className="bg-[#161b27] border border-[#2a3040] rounded-[1vw] px-[2.5vw] py-[2vh] flex flex-col gap-[0.8vh]"
          >
            <p className="font-display text-primary" style={{ fontSize: "2.2vw" }}>
              Zod validation
            </p>
            <p className="font-body text-muted" style={{ fontSize: "2.2vw" }}>
              End-to-end type safety
            </p>
          </div>
        </div>
      </div>

      <div
        className="absolute bottom-[6vh] right-[8vw] font-display text-muted"
        style={{ fontSize: "2.2vw" }}
      >
        05 / 06
      </div>
    </div>
  );
}
