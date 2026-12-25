/** Empty live-map list — radar illustration while waiting for GPS. */
export default function FleetLiveWaitingState() {
  return (
    <div className="fleet-live-waiting">
      <div className="fleet-live-waiting__radar" aria-hidden="true">
        <span className="fleet-live-waiting__ring fleet-live-waiting__ring--a" />
        <span className="fleet-live-waiting__ring fleet-live-waiting__ring--b" />
        <span className="fleet-live-waiting__ring fleet-live-waiting__ring--c" />
        <span className="fleet-live-waiting__sweep" />
        <span className="fleet-live-waiting__dot" />
      </div>
      <p className="fleet-live-waiting__title">Αναμονή ζωντανού σήματος</p>
      <p className="fleet-live-waiting__copy">
        Όταν λεωφορείο ή όχημα ενοικίασης στείλει GPS (Teltonika ή App), εμφανίζεται εδώ με
        φωτογραφία, ταχύτητα και πηγή σήματος.
      </p>
    </div>
  );
}
