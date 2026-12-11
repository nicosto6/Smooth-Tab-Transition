
/*
 * Smooth Tab Transition
 * Zen Browser + Sine
 * Version: 1.1.1
 *
 * TAB TRANSITION:
 * - Independent duration, scale, blur, opacity and easing.
 * - Split View is treated as one visual unit.
 * - No animation between panels of the same Split View.
 * - Glance opening and closing are excluded.
 *
 * LOADING TRANSITION:
 * - Independent duration, scale, blur, opacity and easing.
 * - Each linkedBrowser has its own loading state.
 * - Each Split View panel loads independently.
 * - Native Zen loading indicator remains untouched.
 *
 * GLANCE FIX:
 * - Glance shadow appears only after the page finishes loading.
 * - Glance browser is excluded from Loading Transition.
 * - Closing Glance cannot trigger a loading animation
 *   on the underlying parent page.
 * - Native Glance opening and closing animations are preserved.
 */

(() => {
    "use strict";

    if (window.__smoothTabTransition111) return;
    window.__smoothTabTransition111 = true;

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

    /*
     * Independent state for every linkedBrowser.
     */
    const loadingStates = new WeakMap();

    /*
     * Independent tab transition animations.
     */
    const tabAnimations = new WeakMap();

    /*
     * Browsers temporarily excluded from loading animations
     * after Glance closes.
     */
    const glanceSuppressedUntil = new WeakMap();

    /* ================================================
       PREFERENCES
    ================================================ */

    function getBool(name, fallback) {
        try {
            return Services.prefs.getBoolPref(
                PREFIX + name,
                fallback
            );
        } catch {
            return fallback;
        }
    }

    function getString(name, fallback) {
        try {
            return Services.prefs.getStringPref(
                PREFIX + name,
                String(fallback)
            );
        } catch {
            return String(fallback);
        }
    }

    function getNumber(name, fallback, min, max) {
        const value = Number(
            getString(name, fallback)
        );

        if (!Number.isFinite(value)) {
            return fallback;
        }

        return Math.min(
            max,
            Math.max(min, value)
        );
    }

    function getEasing(name, fallback) {
        const value = getString(name, fallback);

        return (
            EASINGS[value] ||
            EASINGS[fallback] ||
            EASINGS.smooth
        );
    }

    function getSettings() {
        return {
            enabled: getBool(
                "enabled",
                DEFAULTS.enabled
            ),

            duration: getNumber(
                "duration",
                DEFAULTS.duration,
                50,
                3000
            ),

            scale: getNumber(
                "scale",
                DEFAULTS.scale,
                0.5,
                1
            ),

            blur: getNumber(
                "blur",
                DEFAULTS.blur,
                0,
                40
            ),

            opacity: getNumber(
                "opacity",
                DEFAULTS.opacity,
                0,
                1
            ),

            easing: getEasing(
                "easing",
                DEFAULTS.easing
            ),

            loadingEnabled: getBool(
                "loading-enabled",
                DEFAULTS.loadingEnabled
            ),

            loadingDuration: getNumber(
                "loading-duration",
                DEFAULTS.loadingDuration,
                50,
                3000
            ),

            completionDuration: getNumber(
                "completion-duration",
                DEFAULTS.completionDuration,
                50,
                5000
            ),

            loadingScale: getNumber(
                "loading-scale",
                DEFAULTS.loadingScale,
                0.5,
                1
            ),

            loadingBlur: getNumber(
                "loading-blur",
                DEFAULTS.loadingBlur,
                0,
                40
            ),

            loadingOpacity: getNumber(
                "loading-opacity",
                DEFAULTS.loadingOpacity,
                0,
                1
            ),

            loadingEasing: getEasing(
                "loading-easing",
                DEFAULTS.loadingEasing
            ),

            loadingTimeout: getNumber(
                "loading-timeout",
                DEFAULTS.loadingTimeout,
                1000,
                60000
            ),

            respectReducedMotion: getBool(
                "respect-reduced-motion",
                DEFAULTS.respectReducedMotion
            )
        };
    }

    function shouldAnimate(settings) {
        return !(
            settings.respectReducedMotion &&
            reducedMotion.matches
        );
    }

    /* ================================================
       ANIMATION FRAMES
    ================================================ */

    function visibleFrame() {
        return {
            transform: "scale(1)",
            filter: "blur(0px)",
            opacity: 1
        };
    }

    function getTabHiddenFrame(settings) {
        return {
            transform: `scale(${settings.scale})`,
            filter: `blur(${settings.blur}px)`,
            opacity: settings.opacity
        };
    }

    function getLoadingHiddenFrame(settings) {
        return {
            transform: `scale(${settings.loadingScale})`,
            filter: `blur(${settings.loadingBlur}px)`,
            opacity: settings.loadingOpacity
        };
    }

    /* ================================================
       GENERIC ANIMATION
    ================================================ */

    function animate(
        element,
        from,
        to,
        duration,
        easing,
        fill = "none"
    ) {
        if (!element || duration <= 0) {
            return null;
        }

        try {
            return element.animate(
                [from, to],
                {
                    duration,
                    easing,
                    fill
                }
            );
        } catch (error) {
            console.warn(
                "[Smooth Tab Transition] Animation error:",
                error
            );

            return null;
        }
    }

    /* ================================================
       GLANCE DETECTION
    ================================================ */

    /*
     * Detects whether a browser belongs to a Glance view.
     *
     * Zen uses:
     * - .zen-glance-overlay
     * - #zen-glance-detached
     * - zen-glance-tab
     */

    function isGlanceBrowser(browser) {
        if (!browser) return false;

        if (
            browser.closest(".zen-glance-overlay") ||
            browser.closest("#zen-glance-detached")
        ) {
            return true;
        }

        try {
            const tab = gBrowser.getTabForBrowser(browser);

            if (
                tab?.hasAttribute("zen-glance-tab") ||
                tab?.hasAttribute("glance-id")
            ) {
                return true;
            }
        } catch {
            // Browser may not belong to a normal tab.
        }

        return false;
    }

    function isGlanceTab(tab) {
        return Boolean(
            tab &&
            (
                tab.hasAttribute("zen-glance-tab") ||
                tab.hasAttribute("glance-id")
            )
        );
    }

    /*
     * Finds the parent tab associated with a Glance tab.
     *
     * The owner property is preferred.
     * The shared glance-id is used as fallback.
     */

    function getGlanceParentTab(glanceTab) {
        if (!glanceTab) return null;

        if (
            glanceTab.owner &&
            glanceTab.owner !== glanceTab
        ) {
            return glanceTab.owner;
        }

        const glanceID = glanceTab.getAttribute("glance-id");

        if (!glanceID) return null;

        try {
            return Array.from(gBrowser.tabs).find(tab => {
                return (
                    tab !== glanceTab &&
                    tab.getAttribute("glance-id") === glanceID &&
                    !tab.hasAttribute("zen-glance-tab")
                );
            }) || null;
        } catch {
            return null;
        }
    }

    /* ================================================
       GLANCE SHADOW CONTROL
    ================================================ */

    /*
     * Zen normally applies:
     *
     * .browserStack {
     *     box-shadow: var(--zen-big-shadow);
     * }
     *
     * We temporarily hide this shadow while Glance loads.
     *
     * Once the top-level document finishes loading,
     * data-stt-glance-loaded is added to browserStack.
     *
     * The native Zen shadow then becomes visible again.
     */

    function installGlanceShadowStyle() {
        if (
            document.getElementById(
                "smooth-tab-transition-glance-style"
            )
        ) {
            return;
        }

        const style = document.createElement("style");

        style.id = "smooth-tab-transition-glance-style";

        style.textContent = `
            .zen-glance-overlay .browserStack:not(
                [data-stt-glance-loaded="true"]
            ),
            #zen-glance-detached .browserStack:not(
                [data-stt-glance-loaded="true"]
            ) {
                box-shadow: none !important;
            }
        `;

        (document.documentElement || document).appendChild(style);
    }

    function getGlanceStack(browser) {
        return browser?.closest(".browserStack") || null;
    }

    function setGlanceShadowLoaded(browser, loaded) {
        if (!browser) return;

        const stack = getGlanceStack(browser);

        if (!stack) return;

        if (loaded) {
            stack.setAttribute(
                "data-stt-glance-loaded",
                "true"
            );
        } else {
            stack.removeAttribute(
                "data-stt-glance-loaded"
            );
        }
    }

    /* ================================================
       GLANCE CLOSE PROTECTION
    ================================================ */

    /*
     * When Glance closes, Zen restores the parent browser's
     * active state. This can produce progress events even
     * though the parent page has not actually navigated.
     *
     * We suppress loading animations on that parent briefly.
     */

    function suppressParentAfterGlanceClose(glanceTab) {
        const parentTab = getGlanceParentTab(glanceTab);

        const parentBrowser = parentTab?.linkedBrowser;

        if (!parentBrowser) return;

        glanceSuppressedUntil.set(
            parentBrowser,
            Date.now() + 1800
        );

        const state = loadingStates.get(parentBrowser);

        if (state) {
            clearLoadingState(
                parentBrowser,
                state
            );
        }
    }

    function isGlanceSuppressed(browser) {
        const until = glanceSuppressedUntil.get(browser);

        return Boolean(
            until &&
            Date.now() < until
        );
    }

    function onGlanceOpen(event) {
        const glanceTab = event.target;

        if (!isGlanceTab(glanceTab)) return;

        const parentTab = getGlanceParentTab(glanceTab);
        const parentBrowser = parentTab?.linkedBrowser;

        if (!parentBrowser) return;

        /*
         * Suppress accidental parent loading effects
         * while Glance is being opened.
         */
        glanceSuppressedUntil.set(
            parentBrowser,
            Date.now() + 1800
        );
    }

    function onGlanceClose(event) {
        const glanceTab = event.target;

        if (!isGlanceTab(glanceTab)) return;

        suppressParentAfterGlanceClose(glanceTab);
    }

    function onGlanceTabClose(event) {
        const tab = event.target;

        if (!isGlanceTab(tab)) return;

        suppressParentAfterGlanceClose(tab);
    }

    /* ================================================
       TAB TRANSITION
    ================================================ */

    function getTabContainer(tab) {
        const browser = tab?.linkedBrowser;

        if (!browser) return null;

        return (
            browser.closest(".browserSidebarContainer") ||
            browser.closest(".browserStack") ||
            browser.parentElement
        );
    }

    function isSplitViewTab(tab) {
        return Boolean(
            tab?.group?.hasAttribute?.("split-view-group")
        );
    }

    function getTabTransitionTarget(tab) {
        if (!tab) return null;

        if (isSplitViewTab(tab)) {
            return gBrowser.tabpanels || null;
        }

        return getTabContainer(tab);
    }

    function cancelTabAnimation(element) {
        if (!element) return;

        const animation = tabAnimations.get(element);

        if (!animation) return;

        try {
            animation.cancel();
        } catch {
            // Best-effort cleanup.
        }

        tabAnimations.delete(element);
    }

    function animateTabPanel(
        element,
        from,
        to,
        settings
    ) {
        if (
            !element ||
            settings.duration <= 0
        ) {
            return;
        }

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

        tabAnimations.set(
            element,
            animation
        );

        animation.onfinish = () => {
            if (
                tabAnimations.get(element) === animation
            ) {
                tabAnimations.delete(element);
            }
        };
    }

    function animateTabChange(event) {
        const settings = getSettings();

        if (
            !settings.enabled ||
            !shouldAnimate(settings)
        ) {
            return;
        }

        const newTab = gBrowser.selectedTab;
        const oldTab = event.detail?.previousTab;

        if (
            !oldTab ||
            !newTab ||
            oldTab === newTab
        ) {
            return;
        }

        /*
         * Glance is handled by Zen itself.
         * Do not apply normal tab animations to it.
         */
        if (
            isGlanceTab(oldTab) ||
            isGlanceTab(newTab)
        ) {
            return;
        }

        const oldIsSplit = isSplitViewTab(oldTab);
        const newIsSplit = isSplitViewTab(newTab);

        if (
            oldIsSplit &&
            newIsSplit &&
            oldTab.group === newTab.group
        ) {
            return;
        }

        const hidden = getTabHiddenFrame(settings);
        const visible = visibleFrame();

        /*
         * Split View behaves as a single visual unit.
         */
        if (oldIsSplit || newIsSplit) {
            const splitTarget = gBrowser.tabpanels;

            if (!splitTarget) return;

            animateTabPanel(
                splitTarget,
                hidden,
                visible,
                settings
            );

            return;
        }

        const oldContainer = getTabTransitionTarget(oldTab);
        const newContainer = getTabTransitionTarget(newTab);

        if (
            !oldContainer ||
            !newContainer
        ) {
            return;
        }

        animateTabPanel(
            oldContainer,
            visible,
            hidden,
            settings
        );

        animateTabPanel(
            newContainer,
            hidden,
            visible,
            settings
        );
    }

    /* ================================================
       LOADING STATE CLEANUP
    ================================================ */

    function getCurrentFrame(element) {
        const style = window.getComputedStyle(element);

        return {
            transform:
                style.transform === "none"
                    ? "scale(1)"
                    : style.transform,

            filter:
                style.filter === "none"
                    ? "blur(0px)"
                    : style.filter,

            opacity: Number(style.opacity)
        };
    }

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

        if (
            loadingStates.get(browser) === state
        ) {
            loadingStates.delete(browser);
        }
    }

    /* ================================================
       LOADING START
    ================================================ */

    function animateLoadingStart(browser, settings) {
        if (
            !browser ||
            !browser.isConnected
        ) {
            return;
        }

        /*
         * Never animate the Glance browser itself.
         *
         * Its appearance is controlled by Zen's native
         * Glance animation and the delayed shadow rule.
         */
        if (isGlanceBrowser(browser)) {
            setGlanceShadowLoaded(browser, false);
            return;
        }

        /*
         * Do not animate a parent browser during
         * Glance opening or closing.
         */
        if (isGlanceSuppressed(browser)) {
            return;
        }

        const previous = loadingStates.get(browser);

        let startFrame = visibleFrame();

        if (previous) {
            try {
                startFrame = getCurrentFrame(browser);
            } catch {
                startFrame = getLoadingHiddenFrame(settings);
            }

            clearLoadingState(
                browser,
                previous
            );
        }

        const hidden = getLoadingHiddenFrame(settings);

        const state = {
            animation: null,
            timer: null,
            finishing: false
        };

        state.animation = animate(
            browser,
            startFrame,
            hidden,
            settings.loadingDuration,
            settings.loadingEasing,
            "forwards"
        );

        state.timer = window.setTimeout(
            () => {
                finishLoading(browser);
            },
            settings.loadingTimeout
        );

        loadingStates.set(
            browser,
            state
        );
    }

    /* ================================================
       LOADING FINISH
    ================================================ */

    function finishLoading(browser) {
        const state = loadingStates.get(browser);

        if (
            !state ||
            state.finishing
        ) {
            return;
        }

        state.finishing = true;

        if (state.timer) {
            window.clearTimeout(state.timer);
            state.timer = null;
        }

        const settings = getSettings();

        if (
            !settings.loadingEnabled ||
            !shouldAnimate(settings)
        ) {
            clearLoadingState(
                browser,
                state
            );

            return;
        }

        let currentFrame = getLoadingHiddenFrame(settings);

        try {
            currentFrame = getCurrentFrame(browser);
        } catch {
            // Use configured hidden frame.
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
            currentFrame,
            visibleFrame(),
            settings.completionDuration,
            settings.loadingEasing,
            "forwards"
        );

        state.animation = completion;

        if (!completion) {
            clearLoadingState(
                browser,
                state
            );

            return;
        }

        completion.onfinish = () => {
            clearLoadingState(
                browser,
                state
            );
        };
    }

    /* ================================================
       PROGRESS LISTENER
    ================================================ */

    function onProgressStateChange(
        browser,
        webProgress,
        request,
        flags
    ) {
        if (
            !browser ||
            !webProgress?.isTopLevel
        ) {
            return;
        }

        const listener = Ci.nsIWebProgressListener;

        const isNetwork = Boolean(
            flags & listener.STATE_IS_NETWORK
        );

        if (!isNetwork) return;

        const isStart = Boolean(
            flags & listener.STATE_START
        );

        const isStop = Boolean(
            flags & listener.STATE_STOP
        );

        /*
         * GLANCE BROWSER:
         *
         * Hide its shadow when loading starts.
         * Restore the native shadow only after
         * the top-level document finishes loading.
         *
         * No blur or scale animation is applied.
         */
        if (isGlanceBrowser(browser)) {
            if (isStart) {
                setGlanceShadowLoaded(
                    browser,
                    false
                );
            }

            if (isStop) {
                setGlanceShadowLoaded(
                    browser,
                    true
                );
            }

            return;
        }

        /*
         * PARENT BROWSER:
         *
         * Ignore artificial loading events caused
         * by Glance opening or closing.
         */
        if (isGlanceSuppressed(browser)) {
            return;
        }

        const settings = getSettings();

        if (
            !settings.loadingEnabled ||
            !shouldAnimate(settings)
        ) {
            if (!settings.loadingEnabled) {
                const state = loadingStates.get(browser);

                if (state) {
                    clearLoadingState(
                        browser,
                        state
                    );
                }
            }

            return;
        }

        if (isStart) {
            animateLoadingStart(
                browser,
                settings
            );
        }

        if (isStop) {
            finishLoading(browser);
        }
    }

    const progressListener = {
        onStateChange(
            browser,
            webProgress,
            request,
            flags,
            status
        ) {
            try {
                onProgressStateChange(
                    browser,
                    webProgress,
                    request,
                    flags
                );
            } catch (error) {
                console.warn(
                    "[Smooth Tab Transition] Progress listener error:",
                    error
                );
            }
        },

        onProgressChange() {},
        onLocationChange() {},
        onStatusChange() {},
        onSecurityChange() {},
        onContentBlockingEvent() {}
    };

    /* ================================================
       INITIALIZATION
    ================================================ */

    function init() {
        if (
            window.__smoothTabTransition111Initialized
        ) {
            return;
        }

        window.__smoothTabTransition111Initialized = true;

        /*
         * Install the delayed Glance shadow rule.
         */
        installGlanceShadowStyle();

        /*
         * Normal tab transition listener.
         */
        window.addEventListener(
            "TabSelect",
            animateTabChange,
            true
        );

        /*
         * Glance lifecycle events.
         */
        window.addEventListener(
            "GlanceOpen",
            onGlanceOpen,
            true
        );

        window.addEventListener(
            "GlanceClose",
            onGlanceClose,
            true
        );

        /*
         * Backup protection:
         * catch the Glance tab before Zen removes it.
         */
        window.addEventListener(
            "TabClose",
            onGlanceTabClose,
            true
        );

        /*
         * Independent loading listener.
         */
        try {
            gBrowser.addTabsProgressListener(
                progressListener
            );
        } catch (error) {
            console.error(
                "[Smooth Tab Transition] Could not register loading listener:",
                error
            );
        }

        console.log(
            "[Smooth Tab Transition] v1.1.1 Glance Fix loaded successfully."
        );
    }

    if (gBrowser?.tabContainer) {
        init();
    } else {
        window.addEventListener(
            "load",
            init,
            { once: true }
        );
    }

})();
