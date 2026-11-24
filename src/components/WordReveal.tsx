"use client";
import { createElement, useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
gsap.registerPlugin(ScrollTrigger);
type Props = { text: string; className?: string; as?: "h1" | "h2" | "h3" };
export default function WordReveal({ text, className = "", as = "h2" }: Props) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const words = text.trim().split(/\s+/);
    element.replaceChildren(...words.map((word, index) => {
      const span = document.createElement("span");
      span.className = "gsap-word";
      span.textContent = word;
      span.style.display = "inline-block";
      span.style.marginRight = index === words.length - 1 ? "0" : "0.24em";
      return span;
    }));
    const ctx = gsap.context(() => {
      gsap.fromTo(element.querySelectorAll(".gsap-word"),
        { opacity: 0.12, y: 22, rotateX: -24, transformOrigin: "50% 100%" },
        { opacity: 1, y: 0, rotateX: 0, duration: 0.62, stagger: 0.075, ease: "power3.out",
          scrollTrigger: { trigger: element, start: "top 88%", toggleActions: "play none none reverse" } }
      );
    }, element);
    return () => ctx.revert();
  }, [text]);
  return createElement(as, { ref, className }, text);
}