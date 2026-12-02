import org.kotoba.deviceapp.v01.DeviceAppClient;
import org.kotoba.deviceapp.v01.DeviceAppClient.ScopeId;
import org.kotoba.deviceapp.v01.DeviceAppClient.SnapshotBasis;

class WrongType {
    void call(DeviceAppClient client, ScopeId scope, SnapshotBasis basis) throws Exception {
        client.installedApps(scope, scope, basis);
    }
}
