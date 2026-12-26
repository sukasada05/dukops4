(function () {
    "use strict";

    const yearSelect = document.getElementById("reportDriveYear");
    const monthSelect = document.getElementById("reportDriveMonth");
    const villageSelect = document.getElementById("reportDriveVillage");
    const importButton = document.getElementById("reportDriveImport");
    const refreshButton = document.getElementById("reportDriveRefresh");
    const status = document.getElementById("driveReportImportStatus");
    const frame = document.getElementById("reportAppFrame");
    const monthOrder = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
    const pendingAcks = new Map();
    let zipFiles = [];
    let viewerReady = false;
    let viewerReadyWaiters = [];

    function setStatus(message, isError = false) {
        status.textContent = message;
        status.style.color = isError ? "#a11b1b" : "#193b2b";
    }

    function targetOrigin() {
        return window.location.origin === "null" ? "*" : window.location.origin;
    }

    function fillSelect(select, values, placeholder) {
        select.replaceChildren();
        const first = document.createElement("option");
        first.value = "";
        first.textContent = placeholder;
        select.appendChild(first);
        for (const value of values) {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            select.appendChild(option);
        }
        select.disabled = values.length === 0;
    }

    function distinct(values) {
        return [...new Set(values.filter((value) => typeof value === "string" && value.trim()))];
    }

    function refreshMonths() {
        const months = distinct(zipFiles.filter((file) => file.tahun === yearSelect.value).map((file) => file.bulan));
        months.sort((a, b) => {
            const ai = monthOrder.indexOf(a.toLowerCase());
            const bi = monthOrder.indexOf(b.toLowerCase());
            return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b, "id");
        });
        fillSelect(monthSelect, months, "Pilih bulan");
        fillSelect(villageSelect, [], "Pilih bulan");
        importButton.disabled = true;
    }

    function refreshVillages() {
        const villages = distinct(zipFiles
            .filter((file) => file.tahun === yearSelect.value && file.bulan === monthSelect.value)
            .map((file) => file.desa));
        villages.sort((a, b) => a.localeCompare(b, "id"));
        fillSelect(villageSelect, villages, "Pilih desa");
        importButton.disabled = true;
    }

    function reportDate(file) {
        const match = file.name.match(/(\d{1,2})\s+(\d{1,2})\s+(\d{4})\.zip$/i);
        if (match) {
            return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
        }
        const parsed = new Date(file.created);
        if (Number.isNaN(parsed.getTime())) return `${file.tahun}-01-01`;
        return parsed.toISOString().slice(0, 10);
    }

    function compareFiles(a, b) {
        return reportDate(a).localeCompare(reportDate(b)) || a.name.localeCompare(b.name, "id");
    }

    async function loadZipFiles() {
        refreshButton.disabled = true;
        yearSelect.disabled = true;
        monthSelect.disabled = true;
        villageSelect.disabled = true;
        importButton.disabled = true;
        setStatus("Memuat daftar ZIP dari folder tahun/bulan/desa...");
        try {
            const result = await sendToBackend("listFiles", { fileType: "zip" });
            if (!result || result.success === false) throw new Error(result?.error || "Gagal membaca daftar Drive.");
            if (!Array.isArray(result.files)) throw new Error("Respons daftar Drive tidak berisi daftar file.");
            zipFiles = result.files.filter((file) => file && file.id && file.name && /\.zip$/i.test(file.name));
            const years = distinct(zipFiles.map((file) => String(file.tahun || ""))).sort((a, b) => b.localeCompare(a));
            fillSelect(yearSelect, years, years.length ? "Pilih tahun" : "Tidak ada ZIP");
            if (years.length) {
                yearSelect.value = years[0];
                refreshMonths();
                if (monthSelect.options.length > 1) {
                    monthSelect.value = monthSelect.options[monthSelect.options.length - 1].value;
                    refreshVillages();
                }
            }
            setStatus(zipFiles.length
                ? `${zipFiles.length} ZIP ditemukan. Pilih tahun, bulan, dan desa untuk mengisi slot.`
                : "Belum ada ZIP di folder Google Drive.", !zipFiles.length);
        } catch (error) {
            fillSelect(yearSelect, [], "Gagal memuat");
            fillSelect(monthSelect, [], "Pilih tahun");
            fillSelect(villageSelect, [], "Pilih bulan");
            setStatus(`Gagal memuat ZIP Drive: ${error.message}`, true);
        } finally {
            refreshButton.disabled = false;
        }
    }

    function waitForViewer() {
        if (!frame?.contentWindow) return Promise.reject(new Error("Tab dokumentasi belum tersedia."));
        if (viewerReady) return Promise.resolve();
        frame.contentWindow.postMessage({ type: "DUKOPS_REPORT_SYNC_PING" }, targetOrigin());
        return new Promise((resolve, reject) => {
            const waiter = {
                resolve: () => {
                    clearTimeout(timer);
                    resolve();
                }
            };
            const timer = setTimeout(() => {
                viewerReadyWaiters = viewerReadyWaiters.filter((entry) => entry !== waiter);
                reject(new Error("Aplikasi 9 slot belum siap. Buka kembali tab Laporan lalu coba lagi."));
            }, 15000);
            viewerReadyWaiters.push(waiter);
        });
    }

    function sendDriveImport(id, report) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pendingAcks.delete(id);
                reject(new Error(`Impor ZIP ${report.fileName} tidak mendapat jawaban dari tab laporan.`));
            }, 30000);
            pendingAcks.set(id, { resolve, reject, timer });
            frame.contentWindow.postMessage({ type: "DUKOPS_DRIVE_IMPORT", id, report }, targetOrigin());
        });
    }

    function decodeBase64(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return new Blob([bytes], { type: "application/zip" });
    }

    async function importSelectedFiles() {
        const year = yearSelect.value;
        const month = monthSelect.value;
        const village = villageSelect.value;
        if (!year || !month || !village) {
            setStatus("Pilih tahun, bulan, dan desa terlebih dahulu.", true);
            return;
        }
        const selectedFiles = zipFiles
            .filter((file) => String(file.tahun) === year && file.bulan === month && file.desa === village)
            .sort(compareFiles)
            .slice(0, 9);
        if (!selectedFiles.length) {
            setStatus("Tidak ada ZIP untuk pilihan tersebut.", true);
            return;
        }

        importButton.disabled = true;
        try {
            await waitForViewer();
            const group = `${year}|${month}|${village}`;
            const groupLabel = `${village} · ${month} ${year}`;
            frame.contentWindow.postMessage({
                type: "DUKOPS_DRIVE_IMPORT_RESET",
                group,
                groupLabel
            }, targetOrigin());

            let imported = 0;
            for (const file of selectedFiles) {
                setStatus(`Mengimpor ZIP ${imported + 1} dari ${selectedFiles.length}: ${file.name}`);
                const result = await sendToBackend("getFile", { fileId: file.id });
                if (!result || result.success === false) throw new Error(result?.error || `Gagal mengunduh ${file.name}.`);
                if (typeof result.base64 !== "string" || !result.base64) {
                    throw new Error("Endpoint Apps Script getFile belum mengembalikan base64 untuk ZIP. Perbarui handler getFile di Apps Script.");
                }
                const extracted = await window.DukopsReportArchive.extract(decodeBase64(result.base64), village);
                await sendDriveImport(file.id, {
                    village,
                    date: reportDate(file),
                    group,
                    groupLabel,
                    fileName: file.name,
                    imageBlob: extracted.imageBlob,
                    imageName: extracted.imageName,
                    narrative: extracted.narrative,
                    metadata: extracted.metadata
                });
                imported++;
            }
            setStatus(`${imported} ZIP dari ${village}, ${month} ${year} berhasil dimuat ke slot laporan.`);
        } catch (error) {
            setStatus(`Impor ZIP berhenti: ${error.message}`, true);
        } finally {
            importButton.disabled = !villageSelect.value;
        }
    }

    window.addEventListener("message", (event) => {
        if (event.source !== frame?.contentWindow || event.origin !== window.location.origin) return;
        if (event.data?.type === "DUKOPS_REPORT_SYNC_READY") {
            viewerReady = true;
            for (const waiter of viewerReadyWaiters.splice(0)) waiter.resolve();
            return;
        }
        if (event.data?.type !== "DUKOPS_DRIVE_IMPORT_ACK" || typeof event.data.id !== "string") return;
        const pending = pendingAcks.get(event.data.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingAcks.delete(event.data.id);
        if (event.data.ok) pending.resolve();
        else pending.reject(new Error(event.data.error || "Tab laporan menolak ZIP."));
    });

    yearSelect.addEventListener("change", refreshMonths);
    monthSelect.addEventListener("change", refreshVillages);
    villageSelect.addEventListener("change", () => {
        importButton.disabled = !villageSelect.value;
    });
    importButton.addEventListener("click", importSelectedFiles);
    refreshButton.addEventListener("click", loadZipFiles);
})();
