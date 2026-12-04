import { ImageResponse } from "next/og";
export function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#ffbf59",
          color: "#16251f",
          display: "flex",
          flexDirection: "column",
          padding: "62px 85px",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 230,
            fontWeight: 900,
            letterSpacing: -18,
          }}
        >
          otos
        </div>
        <div
          style={{
            display: "flex",
            borderTop: "3px solid #16251f",
            paddingTop: 24,
            fontSize: 48,
          }}
        >
          One Team. One Sound.
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
