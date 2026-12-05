// Generated from schema 7d3f2f0e6d97d085f83daaf47bd64b7b177fd2027ccb6f70f366b0d918c56dd6 and fixture ed46054657e61250b0402b8d1826ae421becd06b5333ac2c49cbc6be4df786a8.
package org.kotoba.deviceapp.v01;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public final class DeviceAppClient {
    public static final String WIRE_VERSION = "device-app-ontology/wire/v0.1";
    private static final int MAX_OUTPUT = 256 * 1024;

    public record DeviceId(String value) {}

    public record ScopeId(String value) {}

    public record SnapshotBasis(String root, String snapshot, String source) {}

    public record Provenance(String sourceBlockCid, String path, String issuer, String device, String scope, String dataRootCid) {}

    public record InstalledApp(String appId, String releaseCid, String installationId, Provenance provenance) {}

    public enum QueryError {
        BASIS_MISMATCH("basis-mismatch"),
        UNKNOWN_VERSION("unknown-version"),
        INVALID_INVENTORY("invalid-inventory"),
        UNOBSERVED("unobserved"),
        INCOMPLETE("incomplete"),
        INVALID_RELATION("invalid-relation"),
        PROVENANCE_MISMATCH("provenance-mismatch");

        private final String wireName;

        QueryError(String wireName) { this.wireName = wireName; }
        public String wireName() { return wireName; }

        static QueryError fromWire(String value) throws TransportError {
            for (QueryError error : values()) {
                if (error.wireName.equals(value)) return error;
            }
            throw new TransportError("unrecognized v0.1 query error");
        }
    }

    public sealed interface Result permits Success, Refusal {}
    public record Success(List<InstalledApp> apps) implements Result {
        public Success { apps = List.copyOf(apps); }
    }
    public record Refusal(QueryError error) implements Result {}

    public static final class TransportError extends IOException {
        TransportError(String message) { super(message); }
        TransportError(String message, Throwable cause) { super(message, cause); }
    }

    private final Path executable;

    public DeviceAppClient(Path executable) {
        this.executable = executable.toAbsolutePath().normalize();
    }

    public Result installedApps(DeviceId device, ScopeId scope, SnapshotBasis basis) throws TransportError {
        Objects.requireNonNull(device);
        Objects.requireNonNull(scope);
        Objects.requireNonNull(basis);
        var start = new ProcessBuilder(List.of(executable.toString(), "--wire", WIRE_VERSION,
                device.value(), scope.value(), basis.root(), basis.snapshot(), basis.source()));
        start.environment().clear();
        start.environment().put("PATH", "/nonexistent");
        start.environment().put("LANG", "C");
        start.environment().put("KEXE_ALLOW", "37,38");
        start.redirectErrorStream(true);
        Process process = null;
        try {
            process = start.start();
            process.getOutputStream().close();
            var stdout = process.getInputStream();
            var reader = new FutureTask<>(() -> {
                try (stdout) { return stdout.readNBytes(MAX_OUTPUT + 1); }
            });
            var thread = new Thread(reader, "device-app-wire-reader");
            thread.setDaemon(true);
            thread.start();
            var timedOut = !process.waitFor(15, TimeUnit.SECONDS);
            if (timedOut || process.exitValue() != 0) {
                throw new TransportError("local native process refused or timed out");
            }
            byte[] output = reader.get(1, TimeUnit.SECONDS);
            if (output.length > MAX_OUTPUT) throw new TransportError("local native response exceeded bounds");
            return parse(output);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new TransportError("local native transport interrupted", error);
        } catch (TransportError error) {
            throw error;
        } catch (IOException | ExecutionException | TimeoutException | IllegalArgumentException error) {
            throw new TransportError("local native transport failed", error);
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
        }
    }

    private static String cell(String value) throws IOException {
        if (value.length() % 2 != 0 || value.chars().anyMatch(c -> !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))) {
            throw new TransportError("invalid v0.1 response cell");
        }
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(HexFormat.of().parseHex(value))).toString();
    }

    private static Result parse(byte[] output) throws IOException {
        String[] lines = StandardCharsets.US_ASCII.newDecoder().decode(ByteBuffer.wrap(output)).toString().split("\n", -1);
        if (!lines[lines.length - 1].isEmpty()) throw new TransportError("truncated v0.1 response");
        String[] header = lines[0].split("\t", -1);
        if (lines.length == 2 && header.length == 3 && header[0].equals(WIRE_VERSION) && header[1].equals("error")) {
            return new Refusal(QueryError.fromWire(header[2]));
        }
        if (header.length != 2 || !header[0].equals(WIRE_VERSION) || !header[1].equals("ok") || lines.length > 10) {
            throw new TransportError("unexpected v0.1 response header");
        }
        var apps = new ArrayList<InstalledApp>();
        for (int index = 1; index < lines.length - 1; index++) {
            String[] parts = lines[index].split("\t", -1);
            if (parts.length != 10 || !parts[0].equals("row")) {
                throw new TransportError("invalid v0.1 response row");
            }
            apps.add(new InstalledApp(cell(parts[1]), cell(parts[2]), cell(parts[3]), new Provenance(cell(parts[4]), cell(parts[5]), cell(parts[6]), cell(parts[7]), cell(parts[8]), cell(parts[9]))));
        }
        return new Success(apps);
    }
}
