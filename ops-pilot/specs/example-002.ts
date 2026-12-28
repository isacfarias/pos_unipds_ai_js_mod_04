//Referencia para  implmentação do sqlite-ops-StoreEvent
import { DatabaseSync } from "node:sqlite";
import type { OpsStore, Incident, IncidentFilter } from "./ops-store.ts";

export class SqliteOpsStore implements OpsStore {
 _db: DatabaseSync;

 constructor(path: process.env.OPSPILOT_DB ?? "./data/opspilot.db") {
    this._db = new DatabaseSync(path);
    this._db.exec(`
        CREATE TABLE IF NOT EXISTS incidents (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        service TEXT NOT NULL,
        severity TEXT NOT NULL CHECK(severity IN ('sev1', 'sev2', 'sev3')),
        status TEXT NOT NULL CHECK(status IN ('open', 'mitigated', 'resolved')),
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME,
        summary TEXT
        );`
        // +  services, alerts, runbooks e o seed idempotente da mercadinho
    );
 }


 listIncidents(filter: IncidentFilter): Incident[] {
    // Implementação do método listIncidents
    const where = filter === "all" ? "": `WHERE status = ?`;
    const stmt = this._db.prepare(`SELECT incidents ${where} ORDER BY created_at`);

    return (filter === "all" ? stmt.all() : stmt.all(filter)) as Incident[];
 }

 //listAlerts(), openIncidents(), resolvedIncidents(), getRunbook(): mesmo padrão prepare statement + retorno tipado

}
