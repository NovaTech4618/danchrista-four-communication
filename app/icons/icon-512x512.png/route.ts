import { ImageResponse } from "next/og";

export const runtime = "edge";
export const contentType = "image/png";
export const size = { width: 512, height: 512 };

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f766e",
        }}
      >
        <div
          style={{
            width: "74%",
            height: "74%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 92,
            background: "#f7f9f8",
            color: "#0f766e",
            fontFamily: "Arial",
            fontSize: 350,
            fontWeight: 800,
          }}
        >
          A
        </div>
      </div>
    ),
    { ...size },
  );
}
