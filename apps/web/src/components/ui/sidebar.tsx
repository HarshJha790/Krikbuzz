// Adapted for in-page navigation from Manu Arora's sidebar on 21st.dev.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { domAnimation, LazyMotion, useReducedMotion } from "framer-motion";
import * as motion from "framer-motion/m";
import { Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

type SidebarState = {
  mobile: boolean;
  pinned: boolean;
  open: boolean;
  toggle: () => void;
  close: () => void;
};
const SidebarContext = createContext<SidebarState | null>(null);

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) throw new Error("Sidebar controls require a Sidebar");
  return context;
}

export function Sidebar({ children }: { children: ReactNode }) {
  const mobile = useMedia("(max-width: 760px)");
  const wide = useMedia("(min-width: 1180px)");
  const [preference, setPreference] = useState(() => localStorage.getItem("sidebar"));
  const [drawer, setDrawer] = useState<"mobile" | "tablet" | null>(null);
  const size = mobile ? "mobile" : "tablet";
  const open = drawer === size && !wide;
  const pinned = wide && preference !== "compact";
  const close = () => setDrawer(null);
  useEffect(() => {
    if (!open) {
      setDrawer(null);
      return;
    }
    if (mobile) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawer(null);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [open, mobile]);
  const toggle = () => {
    if (!wide) return setDrawer(open ? null : size);
    const next = pinned ? "compact" : "expanded";
    setPreference(next);
    localStorage.setItem("sidebar", next);
  };
  return (
    <SidebarContext.Provider value={{ mobile, pinned, open, toggle, close }}>
      <LazyMotion features={domAnimation} strict>
        <div className="shell" data-pinned={pinned}>
          {children}
        </div>
      </LazyMotion>
    </SidebarContext.Provider>
  );
}

export function SidebarTrigger() {
  const { mobile, pinned, open, toggle } = useSidebar();
  const Icon = mobile ? Menu : pinned ? PanelLeftClose : PanelLeftOpen;
  return (
    <button
      type="button"
      className="sidebar-trigger icon-button"
      aria-controls="navigation"
      aria-expanded={open || pinned}
      aria-label={pinned ? "Collapse sidebar" : "Open menu"}
      onClick={toggle}
    >
      <Icon size={21} />
    </button>
  );
}

export function SidebarBody({ children }: { children: ReactNode }) {
  const { mobile, pinned, open, close } = useSidebar();
  const dialog = useRef<HTMLDialogElement>(null);
  const reduce = useReducedMotion();
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const expanded = pinned || open || hover || focus;
  useEffect(() => {
    if (mobile && open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [mobile, open]);
  if (mobile)
    return (
      <dialog
        className="drawer"
        id="navigation"
        aria-label="Match menu"
        ref={dialog}
        onClose={close}
        onPointerDown={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        {open && (
          <motion.div
            className="sidebar"
            initial={{ x: reduce ? 0 : "-100%" }}
            animate={{ x: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <button
              type="button"
              className="dismiss icon-button"
              aria-label="Close menu"
              onClick={close}
            >
              <X size={21} />
            </button>
            {children}
          </motion.div>
        )}
      </dialog>
    );
  return (
    <>
      {open && (
        <button aria-label="Close menu" type="button" className="rail-backdrop" onClick={close} />
      )}
      <motion.aside
        className="sidebar rail"
        id="navigation"
        data-expanded={expanded}
        initial={false}
        animate={{ width: expanded ? 228 : 76 }}
        transition={{ duration: reduce ? 0 : 0.19, ease: "easeOut" }}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setHover(true);
        }}
        onPointerLeave={() => setHover(false)}
        onFocus={(event) => setFocus(event.target.matches(":focus-visible"))}
        onBlur={() => setFocus(false)}
      >
        {children}
      </motion.aside>
    </>
  );
}

export function SidebarLink({
  label,
  icon: Icon,
  active,
  notification,
  onClick,
  children,
}: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  notification?: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  const { close } = useSidebar();
  return (
    <button
      type="button"
      className="nav-item"
      aria-label={label}
      aria-description={notification}
      aria-pressed={active}
      onClick={() => {
        close();
        onClick();
      }}
    >
      <Icon size={20} />
      <span className="nav-label">{label}</span>
      {children}
    </button>
  );
}
