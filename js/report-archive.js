(function () {
    "use strict";

    function archiveEntries(zip, expression) {
        return Object.values(zip.files).filter((entry) => !entry.dir && expression.test(entry.name));
    }

    async function extract(blob, expectedVillage = "") {
        if (!(blob instanceof Blob)) throw new Error("Data ZIP tidak valid.");
        if (!window.JSZip) throw new Error("Pustaka pembaca ZIP belum tersedia.");

        const zip = await window.JSZip.loadAsync(blob);
        const images = archiveEntries(zip, /\.(?:jpe?g|png)$/i);
        if (!images.length) throw new Error("ZIP tidak berisi foto JPG atau PNG.");

        const image = images[0];
        const baseName = image.name.replace(/\.(?:jpe?g|png)$/i, "");
        const textEntries = archiveEntries(zip, /\.txt$/i);
        const narrative = textEntries.find((entry) => entry.name.replace(/\.txt$/i, "") === baseName)
            || textEntries.find((entry) => !/gabungan narasi\.txt$/i.test(entry.name));
        if (!narrative) throw new Error("ZIP tidak berisi file narasi TXT.");
        const metadataEntry = archiveEntries(zip, /\.json$/i)
            .find((entry) => entry.name.replace(/\.json$/i, "") === baseName);
        if (!metadataEntry) throw new Error("ZIP tidak berisi file JSON yang cocok dengan foto.");

        const rawMetadata = JSON.parse(await metadataEntry.async("string"));
        const metadata = Array.isArray(rawMetadata) ? rawMetadata[0] : rawMetadata;
        if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
            throw new Error("Format metadata JSON tidak valid.");
        }
        if (expectedVillage) {
            const actualVillage = typeof metadata.nama_desa === "string" ? metadata.nama_desa.trim() : "";
            if (actualVillage.toLocaleLowerCase("id-ID") !== expectedVillage.trim().toLocaleLowerCase("id-ID")) {
                throw new Error(`ZIP tidak sesuai desa ${expectedVillage}: nama desa pada JSON "${actualVillage || "kosong"}".`);
            }
            const imageFileName = image.name.split("/").pop();
            if (!imageFileName.toLocaleLowerCase("id-ID").startsWith(`${expectedVillage.trim()} `.toLocaleLowerCase("id-ID"))) {
                throw new Error(`Nama foto di ZIP tidak sesuai desa ${expectedVillage}.`);
            }
        }

        const imageBytes = await image.async("uint8array");
        const imageType = /\.png$/i.test(image.name) ? "image/png" : "image/jpeg";
        const imageBlob = new Blob([imageBytes], { type: imageType });
        const narrativeText = await narrative.async("string");
        return { imageBlob, imageName: image.name, narrative: narrativeText, metadata };
    }

    window.DukopsReportArchive = { extract };
})();
