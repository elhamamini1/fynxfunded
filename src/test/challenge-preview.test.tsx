import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ChallengeBuilder from "@/pages/ChallengeBuilder";
import Checkout from "@/pages/Checkout";
import { challengeConfigs } from "@/lib/challengeConfig";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("challenge preview", () => {
  it("retains a selected program through review without agreement, payment or account creation", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<MemoryRouter initialEntries={["/challenge-builder?balance=50000&phase=3-phase&style=swing"]}><ChallengeBuilder /></MemoryRouter>);
    expect(screen.getByText(/purchases are paused/i)).toBeVisible();
    for (let i=0; i<5; i++) fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText(/50,000 \(\$50K\)/)).toBeVisible();
    expect(screen.getByText("Swing")).toBeVisible();
    expect(screen.getAllByText("3 phase").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /plan your risk/i })).toHaveAttribute("href", expect.stringContaining("50000"));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/create challenge|pay \$/i)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(challengeConfigs.map((c,i) => [i,c.label] as const))("supports legacy checkout size %i", (i,label) => {
    render(<MemoryRouter initialEntries={["/checkout?size="+i+"&phase=constructor&currency=EUR"]}><Checkout /></MemoryRouter>);
    expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText("2 phase")).toBeVisible();
    expect(screen.getByText("USD")).toBeVisible();
    expect(screen.getByRole("heading", {name: /payment preview/i})).toBeVisible();
    expect(screen.queryByRole("button", { name: /^pay /i })).toBeNull();
  });
});
