// Stands in for ffmpeg and ffprobe in tests without requiring real media binaries.
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);

if (process.env.FAKE_FAIL === "1") {
  process.stderr.write("ffmpeg version 7.1-fake Copyright (c) 2000-2026\nError: simulated codec failure\n");
  process.exit(1);
}

if (args.includes("-version")) {
  process.stdout.write("ffmpeg version 7.1-fake Copyright (c) 2000-2026\n");
  process.exit(0);
}

if (args.includes("-print_format") && args.includes("json")) {
  const payload = {
    streams: [{ codec_type: "video", codec_name: "h264", width: 1920, height: 1080, r_frame_rate: "24/1" }],
    format: { duration: "4.000000" },
    packets: [{ flags: "K_" }, { flags: "__" }, { flags: "__" }, { flags: "K_" }],
  };
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(0);
}

if (args.includes("-filter_complex") && args.some((a) => a.includes("ssim"))) {
  const line = process.env.FAKE_UNPARSEABLE === "1"
    ? "SSIM output missing score"
    : `[Parsed_ssim_0 @ 0x0] SSIM Y:0.99 U:0.99 V:0.99 All:${process.env.FAKE_SSIM ?? "0.992000"} (20.97)`;
  process.stderr.write(`${line}\n`);
  process.exit(0);
}

const out = args.at(-1);
if (out && !out.startsWith("-") && out !== "-") {
  writeFileSync(out, JSON.stringify({ argv: args }), "utf8");
}
process.exit(0);
