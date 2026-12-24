package de.schornsteinfeger.planer;

import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Rufnummer (z. B. 491711234567) → Anzeige. Liegt nur im privaten Bereich der App und nicht in Cloud-Sicherungen. */
final class AnruferSpeicher {

    private AnruferSpeicher() {}

    private static AtomicFile file(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "anrufer.json"));
    }

    static synchronized void write(Context c, JSONObject map) throws IOException {
        AtomicFile f = file(c);
        if (map.length() == 0) {
            f.delete();
            return;
        }
        FileOutputStream out = f.startWrite();
        try {
            out.write(map.toString().getBytes(StandardCharsets.UTF_8));
            f.finishWrite(out);
        } catch (IOException e) {
            f.failWrite(out);
            throw e;
        }
    }

    static synchronized JSONObject read(Context c) {
        try {
            return new JSONObject(new String(file(c).readFully(), StandardCharsets.UTF_8));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Gleiche Schreibweise wie in der App: nur Ziffern mit Landesvorwahl, ohne Vorwahl gilt Deutschland. */
    static String normalize(String raw) {
        String d = raw == null ? "" : raw.replaceAll("[^\\d+]", "");
        if (d.startsWith("+")) d = d.substring(1);
        else if (d.startsWith("00")) d = d.substring(2);
        else if (d.startsWith("0")) d = "49" + d.substring(1);
        return d.replaceAll("\\D", "");
    }
}
