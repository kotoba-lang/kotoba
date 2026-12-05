import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HexFormat;

import org.kotoba.deviceapp.v01.DeviceAppClient;
import org.kotoba.deviceapp.v01.DeviceAppClient.*;

public class Example {
    public static void main(String[] args) throws Exception {
        var client = new DeviceAppClient(Path.of(args[0]));
        var basis = new SnapshotBasis(args[3], Files.readString(Path.of(args[4])), Files.readString(Path.of(args[5])));
        Result result = client.installedApps(new DeviceId(args[1]), new ScopeId(args[2]), basis);
        if (result instanceof Refusal refusal) {
            System.out.println("error\t" + refusal.error().wireName());
            return;
        }
        System.out.println("ok");
        for (var app : ((Success) result).apps()) {
            var p = app.provenance();
            System.out.print("row");
            for (String field : new String[]{app.appId(), app.releaseCid(), app.installationId(),
                    p.sourceBlockCid(), p.path(), p.issuer(), p.device(), p.scope(), p.dataRootCid()}) {
                System.out.print("\t" + HexFormat.of().formatHex(field.getBytes(StandardCharsets.UTF_8)));
            }
            System.out.println();
        }
    }
}
