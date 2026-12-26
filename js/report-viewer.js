(function () {
    "use strict";

    const grid = document.getElementById("reportSlotGrid");
    const groupLabel = document.getElementById("reportGroup");
    const status = document.getElementById("reportStatus");
    const reports = new Map();
    const objectUrls = [];
    let currentGroup = "";
    let currentLabel = "";

    function targetOrigin() {
        return window.location.origin === "null" ? "*" : window.location.origin;
    }

    function resetGroup(group, label) {
        for (const url of objectUrls.splice(0)) URL.revokeObjectURL(url);
        reports.clear();
        currentGroup = group;
        currentLabel = label;
        groupLabel.textContent = label || "Laporan";
        render();
    }

    function render() {
        for (const url of objectUrls.splice(0)) URL.revokeObjectURL(url);
        grid.replaceChildren();
        const ordered = [...reports.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, "id"));

        for (let index = 0; index < 9; index++) {
            const slot = document.createElement("section");
            slot.className = "report-slot";
            const heading = document.createElement("h2");
            heading.textContent = `Slot ${index + 1}`;
            slot.appendChild(heading);

            const report = ordered[index];
            if (!report) {
                const empty = document.createElement("p");
                empty.className = "report-empty";
                empty.textContent = "Menunggu ZIP laporan.";
                slot.appendChild(empty);
            } else {
                const image = document.createElement("img");
                const imageUrl = URL.createObjectURL(report.imageBlob);
                objectUrls.push(imageUrl);
                image.src = imageUrl;
                image.alt = report.name || `Foto laporan ${index + 1}`;
                slot.appendChild(image);
                const narrative = document.createElement("p");
                narrative.textContent = report.narrative;
                slot.appendChild(narrative);
                const metadata = document.createElement("details");
                const metadataSummary = document.createElement("summary");
                metadataSummary.textContent = "Metadata JSON";
                metadata.appendChild(metadataSummary);
                const metadataContent = document.createElement("pre");
                metadataContent.textContent = JSON.stringify(report.metadata, null, 2);
                metadata.appendChild(metadataContent);
                slot.appendChild(metadata);
                const fileName = document.createElement("p");
                fileName.className = "report-empty";
                fileName.textContent = `${report.date} · ${report.name}`;
                slot.appendChild(fileName);
            }
            grid.appendChild(slot);
        }
        status.textContent = `${Math.min(reports.size, 9)} dari 9 slot terisi${reports.size > 9 ? ` (${reports.size - 9} laporan tambahan diabaikan)` : ""}.`;
    }

    function reportGroup(report) {
        const monthKey = typeof report.date === "string" ? report.date.slice(0, 7) : "";
        const village = typeof report.village === "string" ? report.village : "";
        return {
            key: report.group || `${monthKey}|${village}`,
            label: report.groupLabel || `${village || "Desa"} · ${monthKey || "Periode tidak diketahui"}`
        };
    }

    function importReport(report) {
        if (!report || typeof report.id !== "string" || !(report.imageBlob instanceof Blob) || typeof report.narrative !== "string") {
            throw new Error("Isi foto atau narasi dalam ZIP tidak valid.");
        }
        const group = reportGroup(report);
        if (group.key && group.key !== currentGroup) resetGroup(group.key, group.label);
        if (reports.has(report.id)) return { duplicate: true };

        reports.set(report.id, {
            date: typeof report.date === "string" ? report.date : "",
            imageBlob: report.imageBlob,
            name: typeof report.imageName === "string" ? report.imageName : "Foto laporan",
            narrative: report.narrative,
            metadata: report.metadata
        });
        render();
        return { duplicate: false };
    }

    function acknowledge(type, id, result) {
        window.parent.postMessage({
            type,
            id,
            ok: true,
            duplicate: result.duplicate
        }, targetOrigin());
    }

    window.addEventListener("message", (event) => {
        if (event.source !== window.parent || event.origin !== window.location.origin) return;
        const data = event.data || {};
        if (data.type === "DUKOPS_REPORT_SYNC_PING") {
            window.parent.postMessage({ type: "DUKOPS_REPORT_SYNC_READY" }, targetOrigin());
            return;
        }
        if (data.type === "DUKOPS_DRIVE_IMPORT_RESET") {
            resetGroup(data.group || "", data.groupLabel || "Laporan Google Drive");
            return;
        }
        const syncImport = data.type === "DUKOPS_REPORT_SYNC_IMPORT";
        const driveImport = data.type === "DUKOPS_DRIVE_IMPORT";
        if ((!syncImport && !driveImport) || typeof data.id !== "string") return;

        try {
            const result = importReport({ ...data.report, id: data.id });
            acknowledge(syncImport ? "DUKOPS_REPORT_SYNC_ACK" : "DUKOPS_DRIVE_IMPORT_ACK", data.id, result);
        } catch (error) {
            window.parent.postMessage({
                type: syncImport ? "DUKOPS_REPORT_SYNC_ACK" : "DUKOPS_DRIVE_IMPORT_ACK",
                id: data.id,
                ok: false,
                error: error.message
            }, targetOrigin());
        }
    });

    render();
    window.parent.postMessage({ type: "DUKOPS_REPORT_SYNC_READY" }, targetOrigin());
})();
