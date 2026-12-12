
/*
 * Smooth Tab Transition - Zen Browser + Sine
 * Version: 1.1.2 - Glance Smooth Fix
 *
 * Tab transition: normal tabs + Split View as one visual unit.
 * Loading transition: independent for every linkedBrowser, including Glance.
 * Glance: keep Zen's native open/close animations; preserve rounded clipping;
 * show the shadow only after the Glance document finishes loading.
 */

(() => {
    "use strict";

    if (window.__smoothTabTransition112) return;
    window.__smoothTabTransition112 = true;

    const PREFIX = "smooth-tab-transition.";
    const DEFAULTS = {
        enabled: true,
        duration: 360,
        scale: 0.965,
        blur: 8,
        opacity: 0.55,
        easing: "smooth",
        loadingEnabled: true,
        loadingDuration: 240,
        completionDuration: 520,
        loadingScale: 0.965,
        loadingBlur: 8,
        loadingOpacity: 0.55,
        loadingEasing: "smooth",
        loadingTimeout: 15000,
        respectReducedMotion: true
    };

    const EASINGS = {
        smooth: "cubic-bezier(0.22, 1, 0.36, 1)",
        snappy: "cubic-bezier(0.16, 1, 0.3, 1)",
        soft: "cubic-bezier(0.25, 0.46, 0.45, 0.94)",
        cinematic: "cubic-bezier(0.19, 1, 0.22, 1)",
        linear: "linear"
    };

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    );

    const loadingStates = new WeakMap();
    const tabAnimations = new WeakMap();
    const glanceParentGuards = new WeakMap();

    /* -------------------- PREFERENCES -------------------- */

    function getBool(name, fallback) {
        try {
            return Services.prefs.getBoolPref(PREFIX + name, fallback);
        } catch {
            return fallback;
        }
    }

    function getString(name, fallback) {
        try {
            return Services.prefs.getStringPref(PREFIX + name, String(fallback));
        } catch {
            return String(fallback);
        }
    }

    function getNumber(name, fallback, min, max) {
        const value = Number(getString(name, fallback));
        if (!Number.isFinite(value)) return fallback;
        return Math.min(max, Math.max(min, value));
    }

    function getEasing(name, fallback) {
        const value = getString(name, fallback);
        return EASINGS[value] || EASINGS[fallback] || EASINGS.smooth;
    }

    function getSettings() {
        return {
            enabled: getBool("enabled", DEFAULTS.enabled),
            duration: getNumber("duration", DEFAULTS.duration, 50, 3000),
            scale: getNumber("scale", DEFAULTS.scale, 0.5, 1),
            blur: getNumber("blur", DEFAULTS.blur, 0, 40),
            opacity: getNumber("opacity", DEFAULTS.opacity, 0, 1),
            easing: getEasing("easing", DEFAULTS.easing),

            loadingEnabled: getBool("loading-enabled", DEFAULTS.loadingEnabled),
            loadingDuration: getNumber("loading-duration", DEFAULTS.loadingDuration, 50, 3000),
            completionDuration: getNumber("completion-duration", DEFAULTS.completionDuration, 50, 5000),
            loadingScale: getNumber("loading-scale", DEFAULTS.loadingScale, 0.5, 1),
            loadingBlur: getNumber("loading-blur", DEFAULTS.loadingBlur, 0, 40),
            loadingOpacity: getNumber("loading-opacity", DEFAULTS.loadingOpacity, 0, 1),
            loadingEasing: getEasing("loading-easing", DEFAULTS.loadingEasing),
            loadingTimeout: getNumber("loading-timeout", DEFAULTS.loadingTimeout, 1000, 60000),
            respectReducedMotion: getBool("respect-reduced-motion", DEFAULTS.respectReducedMotion)
        };
    }

    function shouldAnimate(settings) {
        return !(settings.respectReducedMotion && reducedMotion.matches);
    }

    /* -------------------- ANIMATION HELPERS -------------------- */

    function visibleFrame() {
        return {
            transform: "scale(1)",
            filter: "blur(0px)",
            opacity: 1
        };
    }

    function tabHiddenFrame(settings) {
        return {
            transform: `scale(${settings.scale})`,
            filter: `blur(${settings.blur}px)`,
            opacity: settings.opacity
        };
    }

    function loadingHiddenFrame(settings) {
        return {
            transform: `scale(${settings.loadingScale})`,
            filter: `blur(${settings.loadingBlur}px)`,
            opacity: settings.loadingOpacity
        };
    }

    function animate(element, from, to, duration, easing, fill = "none") {
        if (!element || duration <= 0) return null;
        try {
            return element.animate([from, to], { duration, easing, fill });
        } catch (error) {
            console.warn("[Smooth Tab Transition] Animation error:", error);
            return null;
        }
    }

    function currentFrame(element) {
        const style = window.getComputedStyle(element);
        return {
            transform: style.transform === "none" ? "scale(1)" : style.transform,
            filter: style.filter === "none" ? "blur(0px)" : style.filter,
            opacity: Number(style.opacity)
        };
    }

    /* -------------------- GLANCE DETECTION -------------------- */

    function getTabForBrowser(browser) {
        try {
            return gBrowser.getTabForBrowser(browser);
        } catch {
            return null;
        }
    }

    function isGlanceTab(tab) {
        return Boolean(tab && (
            tab.hasAttribute("zen-glance-tab") ||
            tab.hasAttribute("glance-closing")
        ));
    }

    function isGlanceBrowser(browser) {
        if (!browser) return false;

        if (
            browser.hasAttribute("zen-glance-selected") ||
            browser.closest(".browserSidebarContainer.zen-glance-overlay") ||
            browser.closest("#zen-glance-detached")
        ) return true;

        return isGlanceTab(getTabForBrowser(browser));
    }

    function isGlanceParentBrowser(browser) {
        if (!browser) return false;
        const tab = getTabForBrowser(browser);

        return Boolean(
            tab?.hasAttribute("glance-id") ||
            browser.closest(".browserSidebarContainer.zen-glance-background")
        );
    }

    function getGlanceParentTab(glanceTab) {
        const id = glanceTab?.getAttribute("glance-id");
        if (!id) return null;

        try {
            return Array.from(gBrowser.tabs).find(tab =>
                tab !== glanceTab &&
                tab.getAttribute("glance-id") === id &&
                !tab.hasAttribute("zen-glance-tab")
            ) || null;
        } catch {
            return null;
        }
    }

    /* -------------------- GLANCE CORNERS AND SHADOW -------------------- */

    function installGlanceStyle() {
        if (document.getElementById("stt-glance-smooth-style")) return;

        const style = document.createElement("style");
        style.id = "stt-glance-smooth-style";

        style.textContent = `
            :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                .browserContainer {
                border-radius: calc(
                    var(--zen-native-inner-radius) / var(--zen-squircle-value)
                ) !important;
                corner-shape: round;
            }

            :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                .browserContainer .browserStack {
                overflow: hidden !important;
                border-radius: calc(
                    var(--zen-native-inner-radius) / var(--zen-squircle-value)
                ) !important;
                corner-shape: round;
                background: var(--zen-glance-browser-background, Canvas) !important;
                box-shadow: none !important;
            }

            :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                .browserContainer .browserStack > browser {
                background: var(--zen-glance-browser-background, Canvas) !important;
                border-radius: inherit !important;
            }

            /* Shadow is a separate overlay: only its opacity changes. */
            :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                .browserContainer::after {
                content: "";
                position: absolute;
                inset: 0;
                z-index: 5;
                pointer-events: none;
                border-radius: inherit;
                corner-shape: round;
                box-shadow: var(--zen-big-shadow);
                opacity: 0;
                transition: opacity 180ms ease-out;
            }

            :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                .browserContainer[data-stt-glance-loaded="true"]::after {
                opacity: 1;
            }

            @media (prefers-reduced-motion: reduce) {
                :is(.browserSidebarContainer.zen-glance-overlay, #zen-glance-detached)
                    .browserContainer::after {
                    transition: none;
                }
            }
        `;

        (document.documentElement || document).appendChild(style);
    }

    function glanceWrapper(browser) {
        return browser?.closest(".browserContainer") || null;
    }

    /*
     * Apply the rounded geometry as soon as Zen marks the overlay,
     * before its first animated frame can be painted.
     */
    function applyGlanceGeometry(host) {
        if (!host?.querySelector) return;

        const wrapper = host.querySelector(".browserContainer");
        const stack = wrapper?.querySelector(".browserStack");
        const browser = stack?.querySelector("browser");

        if (!wrapper || !stack) return;

        const radius =
            "calc(var(--zen-native-inner-radius) / var(--zen-squircle-value))";
        const background =
            "var(--zen-glance-browser-background, Canvas)";

        wrapper.style.setProperty("border-radius", radius, "important");
        wrapper.style.setProperty("corner-shape", "round", "important");

        stack.style.setProperty("overflow", "hidden", "important");
        stack.style.setProperty("border-radius", radius, "important");
        stack.style.setProperty("corner-shape", "round", "important");
        stack.style.setProperty("background", background, "important");
        stack.style.setProperty("box-shadow", "none", "important");

        if (browser) {
            browser.style.setProperty("background", background, "important");
            browser.style.setProperty("border-radius", "inherit", "important");
        }
    }

    function installGlanceGeometryObserver() {
        if (window.__sttGlanceGeometryObserver) return;

        const observer = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === "attributes") {
                    const target = record.target;

                    if (
                        target.matches?.(
                            ".browserSidebarContainer.zen-glance-overlay"
                        )
                    ) {
                        applyGlanceGeometry(target);
                    }
                }

                if (record.type === "childList") {
                    for (const node of record.addedNodes) {
                        if (node.nodeType !== Node.ELEMENT_NODE) continue;

                        if (
                            node.matches?.(
                                "#zen-glance-detached, .browserSidebarContainer.zen-glance-overlay"
                            )
                        ) {
                            applyGlanceGeometry(node);
                        }

                        node.querySelectorAll?.(
                            "#zen-glance-detached, .browserSidebarContainer.zen-glance-overlay"
                        ).forEach(applyGlanceGeometry);
                    }

                    const detachedHost =
                        record.target.closest?.("#zen-glance-detached");

                    if (detachedHost) applyGlanceGeometry(detachedHost);
                }
            }
        });

        observer.observe(document.documentElement, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ["class"]
        });

        window.__sttGlanceGeometryObserver = observer;
    }

    function setGlanceLoaded(browser, loaded) {
        if (!isGlanceBrowser(browser)) return;

        const wrapper = glanceWrapper(browser);
        if (!wrapper) return;

        if (loaded) {
            wrapper.setAttribute("data-stt-glance-loaded", "true");
        } else {
            wrapper.removeAttribute("data-stt-glance-loaded");
        }
    }

    function onGlanceOpen(event) {
        // Zen dispatches GlanceOpen on the parent after the native opening animation.
        const parentTab = event.target;
        const id = parentTab?.getAttribute?.("glance-id");
        if (!id) return;

        let glanceTab = null;

        try {
            glanceTab = Array.from(gBrowser.tabs).find(tab =>
                tab !== parentTab &&
                tab.hasAttribute("zen-glance-tab") &&
                tab.getAttribute("glance-id") === id
            ) || null;
        } catch {
            return;
        }

        const browser = glanceTab?.linkedBrowser;
        if (!browser) return;

        let loading = false;

        try {
            loading = Boolean(browser.webProgress?.isLoadingDocument);
        } catch {
            // Keep the shadow hidden if load state cannot be determined.
        }

        setGlanceLoaded(browser, !loading);
    }

    function onGlanceClose(event) {
        // Zen dispatches GlanceClose on the child after the native close animation.
        const glanceTab = event.target;
        if (!glanceTab?.getAttribute) return;

        const glanceBrowser = glanceTab.linkedBrowser;

        if (glanceBrowser) {
            const glanceState = loadingStates.get(glanceBrowser);
            if (glanceState) {
                clearLoadingState(glanceBrowser, glanceState);
            }
        }

        const parentBrowser =
            getGlanceParentTab(glanceTab)?.linkedBrowser;

        if (!parentBrowser) return;

        glanceParentGuards.set(parentBrowser, {
            uri: parentBrowser.currentURI?.spec || "",
            expires: Date.now() + 1400,
            sawStart: false
        });

        const parentState = loadingStates.get(parentBrowser);
        if (parentState) {
            clearLoadingState(parentBrowser, parentState);
        }
    }

    function activeGlanceGuard(browser) {
        const guard = glanceParentGuards.get(browser);
        if (!guard) return null;

        if (Date.now() > guard.expires) {
            glanceParentGuards.delete(browser);
            return null;
        }

        const uri = browser.currentURI?.spec || "";

        if (uri && guard.uri && uri !== guard.uri) {
            glanceParentGuards.delete(browser);
            return null;
        }

        return guard;
    }

    /* -------------------- TAB TRANSITION -------------------- */

    function tabContainer(tab) {
        const browser = tab?.linkedBrowser;
        if (!browser) return null;

        return browser.closest(".browserSidebarContainer") ||
            browser.closest(".browserStack") ||
            browser.parentElement;
    }

    function isSplitViewTab(tab) {
        return Boolean(tab?.group?.hasAttribute?.("split-view-group"));
    }

    function tabTransitionTarget(tab) {
        return isSplitViewTab(tab)
            ? (gBrowser.tabpanels || null)
            : tabContainer(tab);
    }

    function cancelTabAnimation(element) {
        const animation = element && tabAnimations.get(element);
        if (!animation) return;

        try {
            animation.cancel();
        } catch {
            // Best-effort cleanup.
        }

        tabAnimations.delete(element);
    }

    function animateTabPanel(element, from, to, settings) {
        if (!element || settings.duration <= 0) return;

        cancelTabAnimation(element);

        const animation = animate(
            element,
            from,
            to,
            settings.duration,
            settings.easing,
            "none"
        );

        if (!animation) return;

        tabAnimations.set(element, animation);

        animation.onfinish = () => {
            if (tabAnimations.get(element) === animation) {
                tabAnimations.delete(element);
            }
        };
    }

    function animateTabChange(event) {
        const settings = getSettings();
        if (!settings.enabled || !shouldAnimate(settings)) return;

        const newTab = gBrowser.selectedTab;
        const oldTab = event.detail?.previousTab;

        if (!oldTab || !newTab || oldTab === newTab) return;

        // Glance already has its own native lift/arc animation.
        if (isGlanceTab(oldTab) || isGlanceTab(newTab)) return;

        const oldSplit = isSplitViewTab(oldTab);
        const newSplit = isSplitViewTab(newTab);

        if (
            oldSplit &&
            newSplit &&
            oldTab.group === newTab.group
        ) {
            return;
        }

        const hidden = tabHiddenFrame(settings);
        const visible = visibleFrame();

        if (oldSplit || newSplit) {
            if (gBrowser.tabpanels) {
                animateTabPanel(
                    gBrowser.tabpanels,
                    hidden,
                    visible,
                    settings
                );
            }
            return;
        }

        const oldContainer = tabTransitionTarget(oldTab);
        const newContainer = tabTransitionTarget(newTab);

        if (!oldContainer || !newContainer) return;

        animateTabPanel(oldContainer, visible, hidden, settings);
        animateTabPanel(newContainer, hidden, visible, settings);
    }

    /* -------------------- LOADING TRANSITION -------------------- */

    function clearLoadingState(browser, state) {
        if (!state) return;

        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }

        if (state.animation) {
            try {
                state.animation.cancel();
            } catch {
                // Best-effort cleanup.
            }
            state.animation = null;
        }

        if (loadingStates.get(browser) === state) {
            loadingStates.delete(browser);
        }
    }

    function animateLoadingStart(browser, settings) {
        if (!browser || !browser.isConnected) return;

        const previous = loadingStates.get(browser);
        let from = visibleFrame();

        if (previous) {
            try {
                from = currentFrame(browser);
            } catch {
                from = loadingHiddenFrame(settings);
            }

            clearLoadingState(browser, previous);
        }

        const state = {
            animation: null,
            timer: null,
            finishing: false
        };

        state.animation = animate(
            browser,
            from,
            loadingHiddenFrame(settings),
            settings.loadingDuration,
            settings.loadingEasing,
            "forwards"
        );

        state.timer = window.setTimeout(
            () => finishLoading(browser),
            settings.loadingTimeout
        );

        loadingStates.set(browser, state);
    }

    function finishLoading(browser) {
        const state = loadingStates.get(browser);
        if (!state || state.finishing) return;

        state.finishing = true;

        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }

        const settings = getSettings();

        if (!settings.loadingEnabled || !shouldAnimate(settings)) {
            clearLoadingState(browser, state);
            return;
        }

        let from = loadingHiddenFrame(settings);

        try {
            from = currentFrame(browser);
        } catch {
            // Use the configured hidden frame.
        }

        if (state.animation) {
            try {
                state.animation.cancel();
            } catch {
                // Best-effort cleanup.
            }
            state.animation = null;
        }

        const completion = animate(
            browser,
            from,
            visibleFrame(),
            settings.completionDuration,
            settings.loadingEasing,
            "forwards"
        );

        state.animation = completion;

        if (!completion) {
            clearLoadingState(browser, state);
            return;
        }

        completion.onfinish = () => {
            clearLoadingState(browser, state);
        };
    }

    /* -------------------- PROGRESS LISTENER -------------------- */

    function onProgressStateChange(browser, webProgress, flags) {
        if (!browser || !webProgress?.isTopLevel) return;

        const listener = Ci.nsIWebProgressListener;
        if (!(flags & listener.STATE_IS_NETWORK)) return;

        const isStart = Boolean(flags & listener.STATE_START);
        const isStop = Boolean(flags & listener.STATE_STOP);
        const glance = isGlanceBrowser(browser);

        /*
         * Zen animates/scales the parent itself during Glance.
         * Never add our loading transform to that background page.
         */
        if (!glance && isGlanceParentBrowser(browser)) {
            const state = loadingStates.get(browser);
            if (state) clearLoadingState(browser, state);
            return;
        }

        /*
         * Ignore unchanged-URI restore notifications during close.
         */
        if (!glance) {
            const guard = activeGlanceGuard(browser);

            if (guard) {
                if (isStart) guard.sawStart = true;

                if (isStop && guard.sawStart) {
                    glanceParentGuards.delete(browser);
                }

                return;
            }
        }

        // Shadow visibility is independent from the Loading Transition toggle.
        if (glance && isStart) {
            setGlanceLoaded(browser, false);
        }

        if (glance && isStop) {
            let stillLoading = false;

            try {
                stillLoading = Boolean(webProgress.isLoadingDocument);
            } catch {
                // STATE_STOP is the fallback signal.
            }

            if (!stillLoading) {
                setGlanceLoaded(browser, true);
            }
        }

        const settings = getSettings();

        if (!settings.loadingEnabled || !shouldAnimate(settings)) {
            const state = loadingStates.get(browser);
            if (state) clearLoadingState(browser, state);
            return;
        }

        if (isStart) {
            // Glance and ordinary pages share the exact same animation path.
            animateLoadingStart(browser, settings);
        }

        if (isStop) {
            finishLoading(browser);
        }
    }

    const progressListener = {
        onStateChange(browser, webProgress, request, flags, status) {
            try {
                onProgressStateChange(browser, webProgress, flags);
            } catch (error) {
                console.warn(
                    "[Smooth Tab Transition] Progress listener error:",
                    error
                );
            }
        },

        onLocationChange(browser, webProgress, request, location, flags) {
            try {
                const guard = glanceParentGuards.get(browser);
                if (!guard) return;

                const newURI = location?.spec || "";

                if (newURI && guard.uri && newURI !== guard.uri) {
                    glanceParentGuards.delete(browser);

                    const settings = getSettings();

                    if (
                        settings.loadingEnabled &&
                        shouldAnimate(settings) &&
                        !isGlanceParentBrowser(browser)
                    ) {
                        animateLoadingStart(browser, settings);
                    }
                }
            } catch (error) {
                console.warn(
                    "[Smooth Tab Transition] Location listener error:",
                    error
                );
            }
        },

        onProgressChange() {},
        onStatusChange() {},
        onSecurityChange() {},
        onContentBlockingEvent() {}
    };

    /* -------------------- INITIALIZATION -------------------- */

    function init() {
        if (window.__smoothTabTransition112Initialized) return;
        window.__smoothTabTransition112Initialized = true;

        installGlanceStyle();
        installGlanceGeometryObserver();

        window.addEventListener("TabSelect", animateTabChange, true);
        window.addEventListener("GlanceOpen", onGlanceOpen, true);
        window.addEventListener("GlanceClose", onGlanceClose, true);

        try {
            gBrowser.addTabsProgressListener(progressListener);
        } catch (error) {
            console.error(
                "[Smooth Tab Transition] Could not register loading listener:",
                error
            );
        }

        console.log(
            "[Smooth Tab Transition] v1.1.2 Glance Smooth Fix loaded successfully."
        );
    }

    if (gBrowser?.tabContainer) {
        init();
    } else {
        window.addEventListener("load", init, { once: true });
    }
})();
