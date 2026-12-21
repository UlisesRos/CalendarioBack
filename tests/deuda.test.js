// Bloqueo por meses anteriores impagos. Correr con: node --test tests/deuda.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

// Que nada lea el .env real ni mande mails
const Module = require('node:module');
const mailerPath = require.resolve('../utils/mailer');
const mailerFalso = new Module(mailerPath);
mailerFalso.filename = mailerPath;
mailerFalso.loaded = true;
mailerFalso.exports = { sendEmail: async () => {} };
require.cache[mailerPath] = mailerFalso;

const mongoose = require('mongoose');
const User = require('../models/User');
const registrarPago = require('../utils/registrarPago');
const { updateUser, saldarDeuda } = require('../controllers/authController');
const { debeAbonarParaInscribirse: bloqueado } = require('../middleware/checkPaymentRestriction');
const { claveMes, cerrarMes } = require('../utils/deuda');

const dic = (dia) => new Date(2026, 11, dia);
const nuevo = (datos = {}) => new User({ username: 'juan', userlastname: 'perez', diasentrenamiento: 3, ...datos });

// Ejecuta fn con findById devolviendo ese usuario y sin tocar la base
const conUsuario = async (user, fn) => {
    const { findById } = User;
    const { startSession } = mongoose;
    user.save = async () => user;
    User.findById = () => Object.assign(Promise.resolve(user), { session: async () => user });
    mongoose.startSession = async () => ({
        startTransaction() {}, async commitTransaction() {}, async abortTransaction() {}, endSession() {},
    });
    try { return await fn(); } finally { User.findById = findById; mongoose.startSession = startSession; }
};

const llamar = async (controlador, user, body) => {
    const res = { status(c) { this.codigo = c; return this; }, json(b) { this.body = b; return this; } };
    await conUsuario(user, () => controlador({ params: { id: user.id }, body }, res));
    return res;
};

// updateMany en memoria, con los operadores que usa cerrarMes
const coleccion = (docs) => ({
    updateMany: async (filtro, { $set = {}, $addToSet = {} }) => {
        for (const d of docs) {
            if (!Object.entries(filtro).every(([k, v]) => d[k] !== v.$ne)) continue;
            Object.assign(d, $set);
            for (const [k, v] of Object.entries($addToSet)) d[k] = [...new Set([...(d[k] || []), v])];
        }
    },
});

test('la deuda de noviembre bloquea todo diciembre; sin deuda se bloquea desde el 12', () => {
    assert.equal(bloqueado({ pago: false, mesesAdeudados: ['2026-11'] }, dic(1)), true);
    assert.equal(bloqueado({ pago: true, mesesAdeudados: ['2026-11'] }, dic(20)), true);
    assert.equal(bloqueado({ pago: false, mesesAdeudados: [] }, dic(11)), false);
    assert.equal(bloqueado({ pago: false }, dic(12)), true);
    assert.equal(bloqueado({ pago: true }, dic(12)), false);
    assert.equal(bloqueado({ role: 'admin', mesesAdeudados: ['2026-11'] }, dic(20)), false);
});

test('cierre de mes: sólo quedan debiendo los que no pagaron, aunque corra dos veces', async () => {
    const pago = { role: 'user', pago: true };
    const debe = { role: 'user', pago: false, mesesAdeudados: ['2026-10'] };
    const admin = { role: 'admin', pago: false };
    const bd = coleccion([pago, debe, admin]);
    await cerrarMes(bd, dic(1));
    await cerrarMes(bd, dic(1));
    assert.equal(pago.pago, false);
    assert.equal(pago.mesesAdeudados, undefined);
    assert.deepEqual(debe.mesesAdeudados, ['2026-10', '2026-11']);
    assert.equal(admin.mesesAdeudados, undefined);

    await cerrarMes(bd, new Date(2027, 0, 1));
    assert.deepEqual(pago.mesesAdeudados, ['2026-12'], 'el cierre de enero marca diciembre');
});

test('Mercado Pago: cubre primero el mes más viejo y no duplica el mismo pago', async () => {
    const user = nuevo({ mesesAdeudados: ['2020-11', '2020-10'] });
    const pagar = (id) => conUsuario(user, () => registrarPago(user.id, 100, 'MP', id));
    await pagar('1');
    await pagar('1');
    assert.deepEqual([...user.mesesAdeudados], ['2020-11']);
    assert.equal(user.pago, false);
    await pagar('2');
    assert.deepEqual([...user.mesesAdeudados], []);
    assert.equal(user.pago, false);
    await pagar('3');
    assert.equal(user.pago, true);
    assert.deepEqual(user.historialPagos.map((p) => p.mes), ['2020-10', '2020-11', claveMes()]);
});

test('Mercado Pago sin ID: un segundo aviso el mismo día es duplicado', async () => {
    const user = nuevo({ mesesAdeudados: ['2020-10', '2020-11'] });
    for (let i = 0; i < 2; i++) await conUsuario(user, () => registrarPago(user.id, 100, 'MP'));
    assert.deepEqual([...user.mesesAdeudados], ['2020-11']);
});

test('admin: pagar o quitar un mes adeudado', async () => {
    const user = nuevo({ mesesAdeudados: ['2020-10', '2020-11'] });
    assert.equal((await llamar(saldarDeuda, user, { mes: '2020-10', accion: 'pagar' })).codigo, 200);
    assert.deepEqual(user.historialPagos.map((p) => p.mes), ['2020-10']);
    assert.equal((await llamar(saldarDeuda, user, { mes: '2020-11', accion: 'quitar' })).codigo, 200);
    assert.equal(user.historialPagos.length, 1);
    assert.deepEqual([...user.mesesAdeudados], []);
    assert.equal((await llamar(saldarDeuda, user, { mes: '2020-11', accion: 'pagar' })).codigo, 400);
});

test('admin: marcar el mes actual no pisa el pago de un mes anterior ni borra la deuda', async () => {
    const user = nuevo({ mesesAdeudados: ['2020-11'], historialPagos: [{ fecha: new Date(), monto: 1, mes: '2020-10' }] });
    await llamar(updateUser, user, { pago: true, fechaPago: 'x', metodopago: 'Efectivo/Transf' });
    assert.deepEqual(user.historialPagos.map((p) => p.mes), ['2020-10', claveMes()]);
    assert.deepEqual([...user.mesesAdeudados], ['2020-11']);
    await llamar(updateUser, user, { pago: false });
    assert.deepEqual(user.historialPagos.map((p) => p.mes), ['2020-10']);
});

test('admin: editar otros datos no cambia el estado de pago', async () => {
    const user = nuevo({ pago: true, fechaPago: '05/12/2026', historialPagos: [{ fecha: new Date(), monto: 1 }] });
    await llamar(updateUser, user, { username: 'juan carlos' });
    await llamar(updateUser, user, { metodopago: 'Efectivo/Transf' });
    assert.equal(user.pago, true);
    assert.equal(user.fechaPago, '05/12/2026');
    assert.equal(user.metodopago, 'Efectivo/Transf');
    assert.equal(user.historialPagos.length, 1);
});
