"use client";

import { useEffect } from "react";
import styles from "./landing.module.css";

/** Where a section counts as seen: a little above the bottom edge, so it draws while it is in view. */
const ROOT_MARGIN = "0px 0px -12% 0px";
/** A thin band 40 % down the viewport: the section crossing it is the one you are in. */
const ACTIVE_MARGIN = "-40% 0px -59% 0px";
const MOTION = styles.motion ?? "motion";
const DRAWN = styles.drawn ?? "drawn";

/**
 * The landing page's only JavaScript. It turns the draw-in on (`.motion` on the page, never with reduced
 * motion) and draws each section once, the first time it enters the viewport (`.drawn`). Until it runs the
 * page is fully drawn, so a server render or a visit without JavaScript never misses a line.
 *
 * A signed-in visitor is sent to the app by `/` on the server (the signed-in hint); the landing page at `/{lang}` is
 * the site, which anyone may read, so it asks nobody about a session (QA BUG-053).
 */
export function LandingMotion() {
  // You are here (P66): the station whose section crosses a line 40 % down the viewport gets `data-active`, so its
  // tick on the rail turns purple. A colour, not a movement: it runs with reduced motion too.
  useEffect(() => {
    const stations = [...document.querySelectorAll<HTMLElement>("[data-landing] [data-station]")];
    if (!stations.length || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((entry) => entry.isIntersecting)?.target;
        if (!hit) return;
        for (const station of stations) station.toggleAttribute("data-active", station === hit);
      },
      { rootMargin: ACTIVE_MARGIN },
    );
    stations.forEach((station) => observer.observe(station));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const page = document.querySelector<HTMLElement>("[data-landing]");
    if (!page || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add(DRAWN);
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: ROOT_MARGIN },
    );
    page.classList.add(MOTION);
    page.querySelectorAll("[data-draw]").forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return null;
}
