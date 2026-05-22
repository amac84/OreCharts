import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    // Pin the workspace root to this project. Without this, Next can
    // accidentally pick up an unrelated lockfile higher up the tree
    // (e.g. in the user's home directory or a OneDrive parent).
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
