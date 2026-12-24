import { createElement } from "react";
import { ImageResponse } from "next/og";

export const runtime = "edge";
const size = { width: 512, height: 512 };

export async function GET() {
  const image = createElement(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#0f766e",
      },
    },
    createElement(
      "div",
      {
        style: {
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
        },
      },
      "A",
    ),
  );

  return new ImageResponse(image, size);
}
