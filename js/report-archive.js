(function () {
    "use strict";

    function archiveEntries(zip, expression) {
        return Object.values(zip.files).filter((entry) => !entry.dir && expression.test(entry.name));
    }

    async function extract(blob) {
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

        const imageBytes = await image.async("uint8array");
        const imageType = /\.png$/i.test(image.name) ? "image/png" : "image/jpeg";
        const imageBlob = new Blob([imageBytes], { type: imageType });
        const narrativeText = await narrative.async("string");
        return { imageBlob, imageName: image.name, narrative: narrativeText };
    }

    window.DukopsReportArchive = { extract };
})();
