package com.localchat.app;

import android.util.Log;

import java.net.DatagramPacket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.util.Enumeration;

/**
 * Отвечает на mDNS-запросы имени localchat.local адресом телефона в Wi-Fi.
 * Благодаря этому на компьютере можно писать http://localchat.local вместо IP.
 */
public class MdnsResponder {
    private static final String TAG = "Mdns";
    private static final String GROUP = "224.0.0.251";
    private static final int PORT = 5353;

    private final String hostName;          // localchat.local
    private MulticastSocket socket;
    private Thread thread;
    private volatile boolean running;

    public MdnsResponder(String hostName) {
        this.hostName = hostName;
    }

    public void start() {
        if (running) return;
        running = true;
        thread = new Thread(new Runnable() {
            public void run() {
                loop();
            }
        }, "mdns");
        thread.setDaemon(true);
        thread.start();
    }

    public void stop() {
        running = false;
        if (socket != null) socket.close();
    }

    private void loop() {
        try {
            socket = new MulticastSocket(null);
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(PORT));
            NetworkInterface ni = wifiInterface();
            if (ni != null) {
                try {
                    socket.setNetworkInterface(ni);
                } catch (Exception ignored) {
                }
                try {
                    socket.joinGroup(new InetSocketAddress(InetAddress.getByName(GROUP), PORT), ni);
                } catch (Exception e) {
                    Log.w(TAG, "joinGroup: " + e);
                }
            }
            socket.setSoTimeout(1000);
            byte[] me = localIp();
            if (me != null) {
                for (int i = 0; i < 3; i++) {
                    sendAnnounce(me);
                    Thread.sleep(250);
                }
            }
            byte[] buf = new byte[2048];
            while (running) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try {
                    socket.receive(p);
                } catch (SocketTimeoutException e) {
                    continue;
                } catch (Exception e) {
                    if (!running) break;
                    continue;
                }
                try {
                    handle(p);
                } catch (Exception e) {
                    Log.w(TAG, "handle: " + e);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "mDNS не запустился: " + e);
        }
    }

    static byte[] localIp() {
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback() || ni.getName() == null) continue;
                String name = ni.getName().toLowerCase();
                if (!name.startsWith("wlan") && !name.startsWith("swlan") && !name.startsWith("eth") && !name.startsWith("ap")) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    InetAddress a = ia.getAddress();
                    if (a != null && a.getAddress().length == 4 && !a.isLoopbackAddress()) {
                        return a.getAddress();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static NetworkInterface wifiInterface() {
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase();
                if (name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap")) return ni;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /** IP телефона в сети, например "192.168.1.42" (или null). */
    public static String localIpString() {
        byte[] ip = localIp();
        if (ip == null) return null;
        try {
            return InetAddress.getByAddress(ip).getHostAddress();
        } catch (Exception e) {
            return null;
        }
    }

    private void handle(DatagramPacket p) throws Exception {
        byte[] d = p.getData();
        int len = p.getLength();
        if (len < 12) return;
        int flags = ((d[2] & 0xFF) << 8) | (d[3] & 0xFF);
        if ((flags & 0x8000) != 0) return;          // это ответ, не запрос
        int qd = ((d[4] & 0xFF) << 8) | (d[5] & 0xFF);
        int off = 12;
        for (int i = 0; i < qd; i++) {
            StringBuilder sb = new StringBuilder();
            int[] pos = new int[]{off};
            if (!readName(d, len, pos, sb)) return;
            off = pos[0];
            if (off + 4 > len) return;
            int qtype = ((d[off] & 0xFF) << 8) | (d[off + 1] & 0xFF);
            off += 4;
            String name = sb.toString();
            if (name.equalsIgnoreCase(hostName) && (qtype == 1 || qtype == 255)) {
                byte[] ip = localIp();
                if (ip != null) {
                    byte[] reply = buildReply(true, d, 12, off, ip);
                    socket.send(new DatagramPacket(reply, reply.length, p.getAddress(), p.getPort()));
                }
            }
        }
    }

    private void sendAnnounce(byte[] ip) throws Exception {
        byte[] pkt = buildReply(false, null, 0, 0, ip);
        DatagramPacket out = new DatagramPacket(pkt, pkt.length, InetAddress.getByName(GROUP), PORT);
        socket.send(out);
    }

    /** Собирает DNS-ответ: A-запись hostName -> ip. */
    private byte[] buildReply(boolean withQuestion, byte[] query, int qStart, int qEnd, byte[] ip) throws Exception {
        byte[] name = encodeName(hostName);
        int qlen = withQuestion ? (qEnd - qStart) : 0;
        int total = 12 + (withQuestion ? (qEnd - 12) : name.length) + 16 + 4;
        byte[] out = new byte[total];
        int i = 0;
        out[i++] = query != null ? query[0] : 0;
        out[i++] = query != null ? query[1] : 0;
        out[i++] = (byte) 0x84;                  // ответ, авторитетный
        out[i++] = 0x00;
        out[i++] = 0; out[i++] = (byte) (withQuestion ? 1 : 0);   // question count
        out[i++] = 0; out[i++] = 1;              // answer count
        out[i++] = 0; out[i++] = 0;
        out[i++] = 0; out[i++] = 0;
        if (withQuestion) {
            System.arraycopy(query, 12, out, i, qEnd - 12);
            i += qEnd - 12;
        } else {
            // без вопроса — имя прямо в ответе
        }
        // answer
        if (withQuestion) {
            out[i++] = (byte) 0xC0; out[i++] = 0x0C;
        } else {
            System.arraycopy(name, 0, out, i, name.length);
            i += name.length;
        }
        out[i++] = 0; out[i++] = 1;              // A
        out[i++] = (byte) 0x80; out[i++] = 1;    // IN + cache-flush
        out[i++] = 0; out[i++] = 0; out[i++] = 0; out[i++] = 120;  // TTL 120
        out[i++] = 0; out[i++] = 4;
        out[i++] = ip[0]; out[i++] = ip[1]; out[i++] = ip[2]; out[i++] = ip[3];
        return out;
    }

    private static byte[] encodeName(String name) {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        for (String part : name.split("\\.")) {
            if (part.length() == 0) continue;
            bos.write(part.length());
            for (int i = 0; i < part.length(); i++) bos.write(part.charAt(i));
        }
        bos.write(0);
        return bos.toByteArray();
    }

    private static boolean readName(byte[] d, int len, int[] pos, StringBuilder sb) {
        int off = pos[0];
        int guard = 0;
        while (off < len && guard++ < 128) {
            int l = d[off] & 0xFF;
            if (l == 0) {
                pos[0] = off + 1;
                return true;
            }
            if ((l & 0xC0) == 0xC0) {
                if (off + 1 >= len) return false;
                int ptr = ((l & 0x3F) << 8) | (d[off + 1] & 0xFF);
                int[] p2 = new int[]{ptr};
                if (!readName(d, len, p2, sb)) return false;
                pos[0] = off + 2;
                return true;
            }
            if (off + 1 + l > len) return false;
            if (sb.length() > 0) sb.append('.');
            sb.append(new String(d, off + 1, l));
            off += 1 + l;
        }
        return false;
    }
}
