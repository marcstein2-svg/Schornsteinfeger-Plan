package de.schornsteinfeger.planer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.telecom.Call;
import android.telecom.CallScreeningService;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationCompat;

/** Zeigt bei einem Anruf Name und Adresse des Kunden als Mitteilung. Anrufe werden nie blockiert oder aufgezeichnet. */
@RequiresApi(api = Build.VERSION_CODES.Q)
public class AnruferDienst extends CallScreeningService {

    private static final String CHANNEL = "anrufer";

    @Override
    public void onScreenCall(@NonNull Call.Details details) {
        respondToCall(details, new CallResponse.Builder().build());   // immer sofort durchstellen
        if (details.getCallDirection() != Call.Details.DIRECTION_INCOMING) return;
        Uri handle = details.getHandle();
        if (handle == null) return;                                   // unterdrückte Nummer
        String label = AnruferSpeicher.read(this).optString(AnruferSpeicher.normalize(handle.getSchemeSpecificPart()), "");
        if (!label.isEmpty()) show(label);
    }

    private void show(String label) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Anrufer-Erkennung", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Zeigt den Kunden an, der gerade anruft");
        ch.setSound(null, null);                                      // es klingelt ja schon
        ch.enableVibration(false);
        nm.createNotificationChannel(ch);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int comma = label.indexOf(", ");
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_sp)
            .setColor(0xFFC79A42)
            .setContentTitle(comma > 0 ? label.substring(0, comma) : label)
            .setContentText(comma > 0 ? label.substring(comma + 2) : "Kunde ruft an")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setTimeoutAfter(90000)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE))
            .build();
        nm.notify(7301, n);
    }
}
