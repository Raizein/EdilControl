/**
 * Specifica OpenAPI 3.1 dell'API per l'ERP. Servita da GET /api/v1/openapi.json (pubblica, senza dati).
 * Tenere allineata con le funzioni api_v1_* della migrazione 0027 e con docs/api-erp.md.
 */
const error = (code: string) => ({
  description: code,
  content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
});
const listParams = [
  { name: "after", in: "query", schema: { type: "string", format: "uuid" }, description: "Cursore: id dell'ultimo elemento ricevuto" },
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 200 } },
];
const readErrors = { "401": error("chiave_non_valida"), "403": error("ambito_non_concesso"), "422": error("parametro_non_valido"), "429": error("limite_superato"), "503": error("servizio_non_disponibile") };

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "EdilControl — API per l'ERP",
    version: "1.0.0",
    description:
      "Lettura del magazzino e invio degli scarichi dei lavori. Chiave per sistema in `Authorization: Bearer <chiave>`, " +
      "creata dal titolare in Impostazioni (mostrata una sola volta). Nessun prezzo, costo, fornitore o dato personale nelle risposte. " +
      "Gli scarichi sono spenti finché il titolare non li attiva per l'azienda.",
  },
  servers: [{ url: "/api/v1" }],
  security: [{ bearer: [] }],
  paths: {
    "/articoli": {
      get: { summary: "Articoli", parameters: listParams, responses: { "200": { description: "Pagina di articoli", content: { "application/json": { schema: { $ref: "#/components/schemas/ArticoliPage" } } } }, ...readErrors } },
    },
    "/magazzini": {
      get: { summary: "Magazzini", responses: { "200": { description: "Magazzini", content: { "application/json": { schema: { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/Magazzino" } } } } } } }, ...readErrors } },
    },
    "/cantieri": {
      get: { summary: "Cantieri (con codice commessa ERP)", parameters: listParams, responses: { "200": { description: "Pagina di cantieri", content: { "application/json": { schema: { $ref: "#/components/schemas/CantieriPage" } } } }, ...readErrors } },
    },
    "/giacenze": {
      get: {
        summary: "Giacenze per articolo e magazzino",
        description: "Senza parametri: tutte. `after_seq` (consigliato, esatto): solo le righe toccate da movimenti con seq maggiore; usare `cursor_seq` della risposta precedente. `updated_since` (approssimato): per data di registrazione, con sovrapposizione di qualche minuto.",
        parameters: [
          { name: "after_seq", in: "query", schema: { type: "integer", minimum: 0 } },
          { name: "updated_since", in: "query", schema: { type: "string", format: "date-time" } },
        ],
        responses: { "200": { description: "Giacenze", content: { "application/json": { schema: { $ref: "#/components/schemas/GiacenzePage" } } } }, ...readErrors },
      },
    },
    "/disponibilita": {
      get: {
        summary: "Materiale che un operatore può usare in un cantiere",
        description: "Solo giacenze > 0, con provenienza: furgone o squadra di cui l'operatore è responsabile, magazzino del cantiere se è assegnato al cantiere o ne è capocantiere (stessa regola dei rapportini). Sono le sole provenienze accettate da POST /scarichi.",
        parameters: [
          { name: "site_code", in: "query", required: true, schema: { type: "string" } },
          { name: "operator_code", in: "query", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Disponibilità", content: { "application/json": { schema: { $ref: "#/components/schemas/Disponibilita" } } } }, "404": error("non_trovato (site_code, operator_code)"), ...readErrors },
      },
    },
    "/movimenti": {
      get: {
        summary: "Movimenti dopo un cursore",
        description: "Ordinati per `seq`, nell'ordine di commit dell'azienda. Ripetere con `after = next_cursor` finché `has_more` è false.",
        parameters: [
          { name: "after", in: "query", schema: { type: "integer", minimum: 0, default: 0 } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 200 } },
        ],
        responses: { "200": { description: "Movimenti", content: { "application/json": { schema: { $ref: "#/components/schemas/MovimentiPage" } } } }, ...readErrors },
      },
    },
    "/scarichi": {
      post: {
        summary: "Scarico di un lavoro (idempotente per event_id)",
        description: "Stesso `event_id` e stessi dati → stesso risultato (200), nessun doppio scarico. Stesso `event_id` con dati diversi → 409. `furgone`: dal furgone o dalla squadra di cui l'operatore è responsabile; `commessa`: dal magazzino del cantiere (operatore assegnato o capocantiere); `auto` (predefinito): prima furgone/squadra, poi cantiere. `centrale` non è più accettato (422); un evento `centrale` già registrato si ripete con lo stesso risultato. Giacenza insufficiente → 422 con articolo, `available` e `sources` (dove si trova per l'operatore).",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Scarico" } } } },
        responses: {
          "201": { description: "Registrato", content: { "application/json": { schema: { $ref: "#/components/schemas/EsitoScarico" } } } },
          "200": { description: "Già registrato con gli stessi dati (duplicate: true)", content: { "application/json": { schema: { $ref: "#/components/schemas/EsitoScarico" } } } },
          "401": error("chiave_non_valida"),
          "403": error("ambito_non_concesso | scritture_disabilitate"),
          "404": error("non_trovato (articolo, site_code, operator_code)"),
          "409": error("event_id_in_conflitto"),
          "413": error("corpo_troppo_grande"),
          "415": error("tipo_non_supportato"),
          "422": error("dati_non_validi | stato_non_valido | giacenza_insufficiente (con available e sources)"),
          "429": error("limite_superato"),
          "503": error("servizio_non_disponibile"),
        },
      },
    },
    "/commesse": {
      post: {
        summary: "Commessa in bozza (ambito commesse:write, idempotente per event_id)",
        description: "Crea una commessa in stato `pianificazione`, avanzamento 0, senza budget, importo, capocantiere o personale: la rende attiva il titolare dall'app. Campi ammessi: `event_id`, `site_code`, `name`, `client`, `address`, `city` e `occurred_at` (facoltativo, solo come dato dell'origine); qualunque altro campo → 422. Codice interno generato dal server. Stesso `event_id` e contenuto → 200 con la risposta salvata (`duplicate: true`); contenuto diverso → 409 `event_id_in_conflitto`; `site_code` già usato → 409 `commessa_esistente` (nessuna commessa viene modificata). Serve l'interruttore delle scritture dell'azienda.",
        requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/Commessa" } } } },
        responses: {
          "201": { description: "Creata", content: { "application/json": { schema: { $ref: "#/components/schemas/EsitoCommessa" } } } },
          "200": { description: "Già creata con gli stessi dati (duplicate: true)", content: { "application/json": { schema: { $ref: "#/components/schemas/EsitoCommessa" } } } },
          "401": error("chiave_non_valida"),
          "403": error("ambito_non_concesso | scritture_disabilitate"),
          "409": error("event_id_in_conflitto | commessa_esistente"),
          "413": error("corpo_troppo_grande"),
          "415": error("tipo_non_supportato"),
          "422": error("dati_non_validi (anche per campi non ammessi)"),
          "429": error("limite_superato"),
          "503": error("servizio_non_disponibile"),
        },
      },
    },
  },
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "ec_<prefisso>_<segreto>" } },
    schemas: {
      Error: {
        type: "object",
        properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" }, available: { type: "number" }, sources: { type: "array", items: { $ref: "#/components/schemas/Fonte" } }, retry_after: { type: "integer" } } } },
      },
      Articolo: {
        type: "object",
        properties: { id: { type: "string", format: "uuid" }, sku: { type: "string" }, name: { type: "string" }, unit: { type: "string" }, category: { type: "string" }, subcategory: { type: ["string", "null"] }, active: { type: "boolean" }, updated_at: { type: "string", format: "date-time" } },
      },
      ArticoliPage: { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/Articolo" } }, next_cursor: { type: ["string", "null"] } } },
      Magazzino: {
        type: "object",
        properties: { id: { type: "string", format: "uuid" }, code: { type: "string" }, name: { type: "string" }, kind: { type: "string", enum: ["principale", "deposito", "furgone", "squadra", "cantiere"] }, is_main: { type: "boolean" }, active: { type: "boolean" }, site_id: { type: ["string", "null"] }, site_code: { type: ["string", "null"] } },
      },
      Cantiere: {
        type: "object",
        properties: { id: { type: "string", format: "uuid" }, code: { type: "string" }, erp_code: { type: ["string", "null"] }, name: { type: "string" }, status: { type: "string" }, start_date: { type: "string", format: "date" }, expected_end_date: { type: "string", format: "date" }, updated_at: { type: "string", format: "date-time" } },
      },
      CantieriPage: { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/Cantiere" } }, next_cursor: { type: ["string", "null"] } } },
      GiacenzePage: {
        type: "object",
        properties: {
          data: { type: "array", items: { type: "object", properties: { product_id: { type: "string" }, warehouse_id: { type: "string" }, quantity: { type: "number" }, last_movement_at: { type: "string", format: "date-time" } } } },
          cursor_seq: { type: "integer" },
          as_of: { type: "string", format: "date-time" },
        },
      },
      Movimento: {
        type: "object",
        properties: {
          id: { type: "string" }, seq: { type: "integer" }, type: { type: "string" }, product_id: { type: "string" }, quantity: { type: "number" },
          from_warehouse_id: { type: ["string", "null"] }, to_warehouse_id: { type: ["string", "null"] }, site_id: { type: ["string", "null"] },
          site_code: { type: ["string", "null"] }, operator_code: { type: ["string", "null"] }, operation_id: { type: ["string", "null"] },
          occurred_at: { type: "string", format: "date-time" }, client_recorded_at: { type: ["string", "null"] }, event_id: { type: ["string", "null"] },
        },
      },
      Fonte: {
        type: "object",
        properties: { warehouse_id: { type: "string" }, warehouse_name: { type: "string" }, kind: { type: "string", enum: ["furgone", "squadra", "cantiere"] }, plate: { type: ["string", "null"] }, available: { type: "number" } },
      },
      Disponibilita: {
        type: "object",
        properties: {
          site_code: { type: "string" }, operator_code: { type: "string" }, as_of: { type: "string", format: "date-time" },
          data: { type: "array", items: { type: "object", properties: { product_id: { type: "string" }, sku: { type: "string" }, name: { type: "string" }, unit: { type: "string" }, quantity: { type: "number" }, source: { $ref: "#/components/schemas/Fonte" } } } },
        },
      },
      Origine: {
        type: "object",
        description: "Salvata sull'operazione di magazzino (immutabile); nessun indirizzo IP.",
        properties: {
          source: { type: "string", enum: ["erp"] }, key_name: { type: ["string", "null"] }, event_id: { type: "string" }, operator_code: { type: "string" },
          operator_name: { type: ["string", "null"] }, site_code: { type: "string" }, occurred_at: { type: "string", format: "date-time" }, received_at: { type: "string", format: "date-time" },
        },
      },
      Commessa: {
        type: "object",
        additionalProperties: false,
        required: ["event_id", "site_code", "name"],
        properties: {
          event_id: { type: "string", pattern: "^[A-Za-z0-9._:-]{1,100}$" },
          site_code: { type: "string", pattern: "^[A-Za-z0-9._-]{1,30}$", description: "Codice commessa ERP (diventa erp_code)" },
          name: { type: "string", maxLength: 120 }, client: { type: "string", maxLength: 200 }, address: { type: "string", maxLength: 200 },
          city: { type: "string", maxLength: 100 }, occurred_at: { type: "string", format: "date-time", description: "Facoltativo: data dell'evento nell'ERP" },
        },
      },
      EsitoCommessa: {
        type: "object",
        properties: {
          event_id: { type: "string" }, duplicate: { type: "boolean" }, site_id: { type: "string" }, code: { type: "string", description: "Codice interno generato" },
          site_code: { type: "string" }, name: { type: "string" },
          status: { type: "string", enum: ["pianificazione"] }, progress: { type: "integer", enum: [0] },
          origin: { type: "object", properties: { source: { type: "string" }, key_name: { type: ["string", "null"] }, event_id: { type: "string" }, site_code: { type: "string" }, occurred_at: { type: ["string", "null"] }, received_at: { type: "string" } } },
        },
      },
      MovimentiPage: { type: "object", properties: { data: { type: "array", items: { $ref: "#/components/schemas/Movimento" } }, next_cursor: { type: "integer" }, has_more: { type: "boolean" } } },
      Scarico: {
        type: "object",
        required: ["event_id", "product_id", "quantity", "site_code", "operator_code", "occurred_at"],
        properties: {
          event_id: { type: "string", pattern: "^[A-Za-z0-9._:-]{1,100}$", description: "Identificativo unico dell'evento nell'ERP (idempotenza per azienda)" },
          product_id: { type: "string", format: "uuid", description: "UUID dell'articolo in EdilControl (da GET /articoli)" },
          quantity: { type: "number", exclusiveMinimum: 0, description: "Al più 3 decimali; intera per le unità a pezzi" },
          site_code: { type: "string", description: "Codice commessa ERP del cantiere" },
          operator_code: { type: "string", description: "Codice operatore ERP della persona" },
          warehouse: { type: "string", enum: ["auto", "furgone", "commessa"], default: "auto" },
          occurred_at: { type: "string", format: "date-time", description: "ISO 8601 con fuso; non nel futuro" },
        },
      },
      EsitoScarico: {
        type: "object",
        properties: {
          event_id: { type: "string" }, duplicate: { type: "boolean" }, operation_id: { type: "string" }, number: { type: "string" },
          affidamento_id: { type: ["string", "null"] }, warehouse: { type: "string" }, warehouse_id: { type: "string" },
          origin: { $ref: "#/components/schemas/Origine" },
          movements: { type: "array", items: { type: "object", properties: { id: { type: "string" }, seq: { type: "integer" }, type: { type: "string" }, quantity: { type: "number" } } } },
        },
      },
    },
  },
} as const;
