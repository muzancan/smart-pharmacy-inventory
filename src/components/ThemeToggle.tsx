"use client";
import { Moon, Sun } from "lucide-react";
import { useThemeMode } from "./ThemeProvider";
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useThemeMode();
  const dark = theme === "dark";
  return <button type="button" className={`theme-toggle ${className}`} onClick={toggleTheme} aria-label={dark ? "Aktifkan mode terang" : "Aktifkan mode gelap"} aria-pressed={dark} title={dark ? "Mode terang" : "Mode gelap"}>
    <span className="theme-toggle-icon">{dark ? <Sun /> : <Moon />}</span><span className="theme-toggle-label">{dark ? "Mode terang" : "Mode gelap"}</span>
  </button>;
}
