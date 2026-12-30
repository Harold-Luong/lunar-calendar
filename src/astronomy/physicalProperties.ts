// NASA/JPL NAIF gm_de440.tpc, 2022-12-14, km³/s². Our planet keys 1–9
// map to NAIF 199–999 (individual bodies), not the system barycentres.
const gm: Record<number, number> = {
    10: 132712440041.27942,
    1: 22031.868551400003,
    2: 324858.592,
    3: 398600.43550702266,
    4: 42828.37362069909,
    5: 126686531.9003704,
    6: 37931206.23436167,
    7: 5793951.256527211,
    8: 6835103.145462294,
    9: 869.6138177608748,
    301: 4902.80011845755,
    401: 0.0007087546066894452,
    402: 0.00009615569648120313,
    501: 5959.915466180539,
    502: 3202.712099607295,
    503: 9887.832752719638,
    504: 7179.283402579837,
    601: 2.503488768152587,
    602: 7.210366688598896,
    603: 41.21352885489587,
    604: 73.11607172482067,
    605: 153.9417519146563,
    606: 8978.137095521046,
    608: 120.5151060137642,
    701: 83.46344431770477,
    702: 85.09338094489388,
    703: 226.9437003741248,
    704: 205.3234302535623,
    705: 4.3195168992321,
    801: 1428.495462910464,
    901: 105.8799888601881,
};

// CODATA 2022 in m³ kg⁻¹ s⁻².
const G = 6.67430e-11;

// JPL Planetary Physical Parameters (km). The renderer uses equatorial
// radii for these planets except Earth. Satellites use mean radii already.
const meanRadii: Record<number, number> = {
    1: 2439.4, 3: 6371.0084, 4: 3389.5, 5: 69911, 6: 58232, 7: 25362, 8: 24622,
};

export function physicalProperties(id: number, modelRadiusKm: number) {
    const mu = gm[id] * 1e9; // km³/s² to m³/s²
    const meanKm = meanRadii[id] ?? modelRadiusKm;
    const radius = meanKm * 1000;
    const surface = (id === 3 ? 6378.1366 : modelRadiusKm) * 1000;
    const mass = mu / G;
    return {
        meanKm,
        mass,
        density: mass / (4 / 3 * Math.PI * radius ** 3),
        gravity: mu / surface ** 2,
        escape: Math.sqrt(2 * mu / radius),
    };
}
