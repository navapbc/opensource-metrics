import { useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export interface TabDef {
  to: string;
  label: string;
}

/**
 * WAI-ARIA tablist over routes: roving tabindex (only the active tab is in the
 * tab order) with Left/Right/Home/End arrow-key navigation. Each tab navigates
 * to its route; the routed content is the tabpanel.
 */
export function Tabs({ tabs }: { tabs: TabDef[] }) {
  const location = useLocation();
  const navigate = useNavigate();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.to === location.pathname),
  );

  const focusTab = (index: number) => {
    const clamped = (index + tabs.length) % tabs.length;
    refs.current[clamped]?.focus();
    navigate(tabs[clamped].to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowRight":
        e.preventDefault();
        focusTab(activeIndex + 1);
        break;
      case "ArrowLeft":
        e.preventDefault();
        focusTab(activeIndex - 1);
        break;
      case "Home":
        e.preventDefault();
        focusTab(0);
        break;
      case "End":
        e.preventDefault();
        focusTab(tabs.length - 1);
        break;
    }
  };

  return (
    <div role="tablist" aria-label="Dashboard views" className="tabs" onKeyDown={onKeyDown}>
      {tabs.map((tab, i) => {
        const selected = i === activeIndex;
        return (
          <button
            key={tab.to}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={`tab-${i}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={`tab${selected ? " tab--active" : ""}`}
            onClick={() => navigate(tab.to)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
