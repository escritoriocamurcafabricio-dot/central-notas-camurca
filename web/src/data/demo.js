export const stores = [
  { id: "loja1", name: "Loja 1", short: "L1" },
  { id: "loja2", name: "Loja 2", short: "L2" },
  { id: "loja3", name: "Loja 3", short: "L3" },
  { id: "loja4", name: "Loja 4", short: "L4" },
  { id: "loja5", name: "Loja 5", short: "L5" }
];

// Dados fictícios apenas para visualizar a interface.
// Não representam notas reais nem são enviados ao Worker.
export const demoInvoices = [
  { id: "demo-001", storeId: "loja1", issuer: "Distribuidora Exemplo Ltda.", number: "000.035.540", date: "2026-12-08", due: "2026-12-22", amount: 1842.9, status: "Recebida", key: "35261200000000000000550010000355401167162973" },
  { id: "demo-002", storeId: "loja2", issuer: "Comercial Modelo S.A.", number: "000.018.204", date: "2026-12-08", due: "2026-12-18", amount: 926.4, status: "Recebida", key: "35261200000000000000550010000182041167162974" },
  { id: "demo-003", storeId: "loja1", issuer: "Alimentos do Brasil Ltda.", number: "000.004.871", date: "2026-12-07", due: "2026-12-14", amount: 3275.0, status: "Vencimento próximo", key: "35261200000000000000550010000048711167162975" },
  { id: "demo-004", storeId: "loja3", issuer: "Embalagens Central Ltda.", number: "000.009.115", date: "2026-12-06", due: "2026-12-28", amount: 458.75, status: "Recebida", key: "35261200000000000000550010000091151167162976" },
  { id: "demo-005", storeId: "loja5", issuer: "Fornecedor Exemplo ME", number: "000.002.067", date: "2026-12-05", due: "2026-12-10", amount: 712.3, status: "Vencimento próximo", key: "35261200000000000000550010000020671167162977" },
  { id: "demo-006", storeId: "loja4", issuer: "Atacado Ilustrativo Ltda.", number: "000.006.302", date: "2026-12-04", due: "2026-12-30", amount: 2190.0, status: "Recebida", key: "35261200000000000000550010000063021167162978" }
];
