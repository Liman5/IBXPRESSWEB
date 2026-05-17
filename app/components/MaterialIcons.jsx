"use client";
import { useEffect } from "react";

export default function MaterialIcons() {
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/icon?family=Material+Icons&display=optional";
    document.head.appendChild(link);
  }, []);
  return null;
}
