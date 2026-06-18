import { disposeDugRunner, startDugRunner } from "./infinite-dug.js";

const root = document.querySelector("[data-infinite-dug-root]");
const canvas = root?.querySelector("[data-role='canvas']");

if (canvas instanceof HTMLCanvasElement) {
    configureGameShell(root);
    startDugRunner(canvas, "./images/dug.png");
    window.addEventListener("pagehide", () => disposeDugRunner(canvas), { once: true });
}

function configureGameShell(container) {
    let lastTouchEndAt = 0;

    const preventDefault = (event) => {
        if (event.cancelable) {
            event.preventDefault();
        }
    };

    container.addEventListener("contextmenu", preventDefault);
    container.addEventListener("touchstart", (event) => {
        if (event.touches.length > 1) {
            preventDefault(event);
        }
    }, { passive: false });
    container.addEventListener("touchend", (event) => {
        const now = performance.now();

        if (now - lastTouchEndAt < 300) {
            preventDefault(event);
        }

        lastTouchEndAt = now;
    }, { passive: false });
    document.addEventListener("dblclick", preventDefault);
    document.addEventListener("gesturestart", preventDefault);
}
