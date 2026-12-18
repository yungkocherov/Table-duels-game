package com.yungkocherov.tableduel;

import android.content.Context;

import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Связь двух телефонов поблизости через Nearby Connections (Bluetooth и Wi-Fi напрямую, без интернета).
 * Один телефон создаёт игру (advertising), второй находит её (discovery) и подключается.
 * Дальше оба просто пересылают друг другу текстовые сообщения с состоянием партии.
 *
 * Все события уходят в игру (JavaScript) через Sink: имя события и JSON с данными.
 */
final class NearbyLink {

    interface Sink {
        void emit(String event, String json);
    }

    private static final String SERVICE_ID = "com.yungkocherov.tableduel.link";
    private static final Strategy STRATEGY = Strategy.P2P_POINT_TO_POINT;

    private final ConnectionsClient client;
    private final Sink sink;
    private final Map<String, String> found = new LinkedHashMap<>();
    private final Map<String, String> names = new HashMap<>();
    private volatile String endpointId;
    private String myName = "Игрок";

    NearbyLink(Context context, Sink sink) {
        this.client = Nearby.getConnectionsClient(context);
        this.sink = sink;
    }

    void start(String mode, String name) {
        stop();
        myName = (name == null || name.trim().isEmpty()) ? "Игрок" : name.trim();
        if ("host".equals(mode)) {
            AdvertisingOptions options = new AdvertisingOptions.Builder().setStrategy(STRATEGY).build();
            client.startAdvertising(myName, SERVICE_ID, lifecycle, options)
                    .addOnSuccessListener(unused -> sink.emit("hosting", "{}"))
                    .addOnFailureListener(e -> error("Не получилось создать игру", e));
        } else {
            DiscoveryOptions options = new DiscoveryOptions.Builder().setStrategy(STRATEGY).build();
            client.startDiscovery(SERVICE_ID, discovery, options)
                    .addOnSuccessListener(unused -> sink.emit("discovering", "{}"))
                    .addOnFailureListener(e -> error("Не получилось начать поиск игры", e));
        }
    }

    void connect(String id) {
        client.requestConnection(myName, id, lifecycle)
                .addOnFailureListener(e -> error("Не получилось подключиться", e));
    }

    void send(String text) {
        String id = endpointId;
        if (id != null && text != null) {
            client.sendPayload(id, Payload.fromBytes(text.getBytes(StandardCharsets.UTF_8)));
        }
    }

    void stop() {
        client.stopAdvertising();
        client.stopDiscovery();
        client.stopAllEndpoints();
        endpointId = null;
        found.clear();
        names.clear();
    }

    private final ConnectionLifecycleCallback lifecycle = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(String id, ConnectionInfo info) {
            names.put(id, info.getEndpointName());
            sink.emit("connecting", nameJson(info.getEndpointName()));
            // Подтверждение не спрашиваем: игроки сидят рядом и сами нажали «Создать» и «Найти»
            client.acceptConnection(id, payloads)
                    .addOnFailureListener(e -> error("Не получилось подключиться", e));
        }

        @Override
        public void onConnectionResult(String id, ConnectionResolution resolution) {
            if (resolution.getStatus().isSuccess()) {
                endpointId = id;
                client.stopAdvertising();
                client.stopDiscovery();
                sink.emit("connected", nameJson(names.get(id)));
            } else {
                error("Соединение не установлено", new ApiException(resolution.getStatus()));
            }
        }

        @Override
        public void onDisconnected(String id) {
            if (id.equals(endpointId)) {
                endpointId = null;
                sink.emit("disconnected", "{}");
            }
        }
    };

    private final EndpointDiscoveryCallback discovery = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(String id, DiscoveredEndpointInfo info) {
            if (SERVICE_ID.equals(info.getServiceId())) {
                found.put(id, info.getEndpointName());
                emitFound();
            }
        }

        @Override
        public void onEndpointLost(String id) {
            found.remove(id);
            emitFound();
        }
    };

    private final PayloadCallback payloads = new PayloadCallback() {
        @Override
        public void onPayloadReceived(String id, Payload payload) {
            if (payload.getType() != Payload.Type.BYTES) return;
            byte[] bytes = payload.asBytes();
            if (bytes == null) return;
            try {
                JSONObject o = new JSONObject();
                o.put("data", new String(bytes, StandardCharsets.UTF_8));
                sink.emit("msg", o.toString());
            } catch (JSONException ignored) {
                // строка всегда кладётся в JSON без ошибок
            }
        }

        @Override
        public void onPayloadTransferUpdate(String id, PayloadTransferUpdate update) {
            // сообщения короткие и приходят целиком, следить за ходом передачи не нужно
        }
    };

    private void emitFound() {
        try {
            JSONArray list = new JSONArray();
            for (Map.Entry<String, String> e : found.entrySet()) {
                list.put(new JSONObject().put("id", e.getKey()).put("name", e.getValue()));
            }
            sink.emit("found", new JSONObject().put("list", list).toString());
        } catch (JSONException ignored) {
            // см. выше
        }
    }

    private static String nameJson(String name) {
        try {
            return new JSONObject().put("name", name == null ? "" : name).toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    private void error(String what, Exception e) {
        String detail = "";
        if (e instanceof ApiException) {
            int code = ((ApiException) e).getStatusCode();
            detail = " (" + ConnectionsStatusCodes.getStatusCodeString(code) + ", код " + code + ")";
        } else if (e != null && e.getMessage() != null) {
            detail = " (" + e.getMessage() + ")";
        }
        try {
            String message = what + detail + ". Проверьте, что на обоих телефонах включены Bluetooth и Wi-Fi, и попробуйте ещё раз.";
            sink.emit("error", new JSONObject().put("message", message).toString());
        } catch (JSONException ignored) {
            sink.emit("error", "{}");
        }
    }
}
