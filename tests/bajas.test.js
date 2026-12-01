// Tests del bloqueo de bajas cercanas a la clase.
// No usan base de datos: se reemplazan las llamadas a Mongo por versiones en memoria.
// Ejecutar con:  node --test tests/bajas.test.js

const test = require('node:test');
const { mock } = require('node:test');
const assert = require('node:assert/strict');

// utils/mailer.js carga el .env con dotenv, que no pisa variables ya definidas: con esto el
// MONGO_URI real nunca llega a este proceso (igual los tests no se conectan a ninguna base)
process.env.MONGO_URI = 'mongodb://127.0.0.1:1/tests-sin-conexion';

const Calendar = require('../models/Calendar');
const Reserva = require('../models/Reserva');
const {
    ahoraEnArgentina,
    estadoBloqueoBaja,
} = require('../utils/bajas');
const { quitarDelHorario, CalendarError } = require('../utils/reservas');

// Argentina es UTC-3 todo el año: 17:45 en Argentina = 20:45 UTC
const ar = (anio, mes, dia, hora, minuto = 0, segundo = 0) => Date.UTC(anio, mes - 1, dia, hora + 3, minuto, segundo);

// Lunes 5/10/2026 (el 7/10/2026 es miércoles)
const LUNES = (hora, minuto = 0, segundo = 0) => ar(2026, 10, 5, hora, minuto, segundo);
const SABADO = (hora, minuto = 0, segundo = 0) => ar(2026, 10, 10, hora, minuto, segundo);

// ---------------------------------------------------------------------------
// Hora argentina
// ---------------------------------------------------------------------------
test('ahoraEnArgentina: día y minutos en hora argentina', () => {
    const a = ahoraEnArgentina(LUNES(17, 45, 30));
    assert.equal(a.dia, 'lunes');
    assert.equal(a.minutos, 17 * 60 + 45 + 0.5);
});

test('ahoraEnArgentina: la medianoche es 00 (no 24) y el cambio de día respeta Argentina', () => {
    const ultimoSegundo = ahoraEnArgentina(ar(2026, 10, 31, 23, 59, 59));
    assert.equal(ultimoSegundo.dia, 'sábado');

    const primerSegundo = ahoraEnArgentina(ar(2026, 11, 1, 0, 0, 0));
    assert.equal(primerSegundo.dia, 'domingo');
    assert.equal(primerSegundo.minutos, 0);

    // El día cambia a las 03:00 UTC (00:00 de Argentina), no a las 00:00 UTC
    assert.equal(ahoraEnArgentina(Date.UTC(2026, 10, 1, 2, 59, 59)).dia, 'sábado');
    assert.equal(ahoraEnArgentina(Date.UTC(2026, 10, 1, 3, 0, 0)).dia, 'domingo');
});

// ---------------------------------------------------------------------------
// Ventana de bloqueo: 15 minutos antes hasta que termina la clase
// ---------------------------------------------------------------------------
test('estadoBloqueoBaja: límites exactos de la ventana (clase de las 18)', () => {
    const slot = { day: 'lunes', hour: '18' };

    assert.equal(estadoBloqueoBaja(slot, LUNES(10, 0)).bloqueado, false, 'a la mañana se puede');
    assert.equal(estadoBloqueoBaja(slot, LUNES(17, 44, 59)).bloqueado, false, '15:01 antes todavía se puede');

    const justo = estadoBloqueoBaja(slot, LUNES(17, 45, 0));
    assert.equal(justo.bloqueado, true, 'a los 15 minutos exactos ya no');
    assert.equal(justo.enCurso, false);
    assert.equal(justo.minutosParaInicio, 15);

    const casi = estadoBloqueoBaja(slot, LUNES(17, 59, 30));
    assert.equal(casi.bloqueado, true);
    assert.equal(casi.minutosParaInicio, 1);

    const empezo = estadoBloqueoBaja(slot, LUNES(18, 0, 0));
    assert.equal(empezo.bloqueado, true);
    assert.equal(empezo.enCurso, true);
    assert.equal(empezo.minutosParaInicio, 0);

    assert.equal(estadoBloqueoBaja(slot, LUNES(18, 59, 59)).bloqueado, true, 'durante la clase sigue bloqueado');
    assert.equal(estadoBloqueoBaja(slot, LUNES(19, 0, 0)).bloqueado, false, 'terminada la clase ya no');
});

test('estadoBloqueoBaja: sólo aplica el mismo día de la semana', () => {
    const slot = { day: 'lunes', hour: '18' };
    const martes = ar(2026, 10, 6, 17, 50);
    assert.equal(estadoBloqueoBaja(slot, martes).bloqueado, false);
    // Otro turno del mismo día, lejos de la clase
    assert.equal(estadoBloqueoBaja({ day: 'lunes', hour: '8' }, LUNES(17, 50)).bloqueado, false);
});

test('estadoBloqueoBaja: el sábado tras el reinicio de las 12 hs los turnos son de la semana siguiente', () => {
    assert.equal(estadoBloqueoBaja({ day: 'sábado', hour: '12' }, SABADO(11, 50)).bloqueado, true);
    assert.equal(estadoBloqueoBaja({ day: 'sábado', hour: '12' }, SABADO(12, 0)).bloqueado, false);
    assert.equal(estadoBloqueoBaja({ day: 'sábado', hour: '12' }, SABADO(12, 30)).bloqueado, false);
    assert.equal(estadoBloqueoBaja({ day: 'sábado', hour: '11' }, SABADO(11, 30)).bloqueado, true);
    assert.equal(estadoBloqueoBaja({ day: 'sábado', hour: '9' }, SABADO(8, 50)).bloqueado, true);
});

test('estadoBloqueoBaja: datos inválidos nunca bloquean', () => {
    assert.equal(estadoBloqueoBaja({ day: 'lunes', hour: 'abc' }, LUNES(17, 50)).bloqueado, false);
    assert.equal(estadoBloqueoBaja({ day: 'domingo', hour: '18' }, LUNES(17, 50)).bloqueado, false);
});

// ---------------------------------------------------------------------------
// quitarDelHorario completo (calendario en memoria)
// ---------------------------------------------------------------------------
const armarEscenario = ({ horario = ['juan perez', 'ana gomez', null, null] } = {}) => {
    const calendario = { _id: 'cal1', lunes: { tarde: { 18: [...horario] } } };
    const originales = {
        findOne: Calendar.collection.findOne,
        updateOne: Calendar.collection.updateOne,
        findOneAndDelete: Reserva.findOneAndDelete,
    };

    Calendar.collection.findOne = async () => ({ _id: calendario._id, lunes: { tarde: { 18: [...calendario.lunes.tarde[18]] } } });
    Calendar.collection.updateOne = async (filtro, update) => {
        const esperado = JSON.stringify(filtro['lunes.tarde.18']);
        if (JSON.stringify(calendario.lunes.tarde[18]) !== esperado) return { matchedCount: 0 };
        calendario.lunes.tarde[18] = [...update.$set['lunes.tarde.18']];
        return { matchedCount: 1 };
    };
    // Sin lista de reserva
    Reserva.findOneAndDelete = () => ({ lean: async () => null });

    return {
        calendario,
        restaurar: () => {
            Calendar.collection.findOne = originales.findOne;
            Calendar.collection.updateOne = originales.updateOne;
            Reserva.findOneAndDelete = originales.findOneAndDelete;
        },
    };
};

const juan = { _id: 'u1', username: 'Juan', userlastname: 'Perez', role: 'user' };
const admin = { _id: 'admin', username: 'Ana', userlastname: 'Admin', role: 'admin' };
const pedido = { day: 'lunes', shift: 'tarde', hour: '18', index: 0 };

const conReloj = async (ms, fn) => {
    mock.timers.enable({ apis: ['Date'], now: ms });
    try {
        return await fn();
    } finally {
        mock.timers.reset();
    }
};

test('quitarDelHorario: con tiempo de sobra se borra', async () => {
    const esc = armarEscenario();
    try {
        const r = await conReloj(LUNES(16, 0), () => quitarDelHorario({ solicitante: juan, ...pedido }));
        assert.equal(r.removido, 'juan perez');
        assert.equal(esc.calendario.lunes.tarde[18][0], null);
        assert.equal(r.bajas, undefined, 'ya no hay contador de bajas');
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: a 15 minutos de la clase se rechaza y no se modifica nada', async () => {
    const esc = armarEscenario();
    try {
        await assert.rejects(
            conReloj(LUNES(17, 45), () => quitarDelHorario({ solicitante: juan, ...pedido })),
            (error) => {
                assert.ok(error instanceof CalendarError);
                assert.equal(error.status, 403);
                assert.equal(error.code, 'BAJA_BLOQUEADA');
                assert.equal(error.extra.enCurso, false);
                assert.equal(error.extra.minutosParaInicio, 15);
                assert.deepEqual(error.slot, { day: 'lunes', shift: 'tarde', hour: '18' });
                return true;
            }
        );
        assert.equal(esc.calendario.lunes.tarde[18][0], 'juan perez', 'sigue anotado');
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: con la clase en curso también se rechaza', async () => {
    const esc = armarEscenario();
    try {
        await assert.rejects(
            conReloj(LUNES(18, 20), () => quitarDelHorario({ solicitante: juan, ...pedido })),
            (error) => error.code === 'BAJA_BLOQUEADA' && error.extra.enCurso === true
        );
        assert.equal(esc.calendario.lunes.tarde[18][0], 'juan perez');
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: el admin puede quitar a cualquiera en cualquier momento', async () => {
    const esc = armarEscenario();
    try {
        const r = await conReloj(LUNES(17, 50), () => quitarDelHorario({
            solicitante: admin, day: 'lunes', shift: 'tarde', hour: '18', index: 1, nombre: 'ana gomez',
        }));
        assert.equal(r.removido, 'ana gomez');
        assert.equal(esc.calendario.lunes.tarde[18][1], null);
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: mover turno respeta el bloqueo', async () => {
    const esc = armarEscenario();
    try {
        const r = await conReloj(LUNES(16, 0), () => quitarDelHorario({ solicitante: juan, ...pedido, esMovimiento: true }));
        assert.equal(r.removido, 'juan perez');
    } finally {
        esc.restaurar();
    }

    const esc2 = armarEscenario();
    try {
        await assert.rejects(
            conReloj(LUNES(17, 50), () => quitarDelHorario({ solicitante: juan, ...pedido, esMovimiento: true })),
            (error) => error.code === 'BAJA_BLOQUEADA' && /mover/.test(error.message)
        );
        assert.equal(esc2.calendario.lunes.tarde[18][0], 'juan perez');
    } finally {
        esc2.restaurar();
    }
});

test('quitarDelHorario: quien no está anotado recibe NO_INSCRIPTO, no el bloqueo', async () => {
    const esc = armarEscenario({ horario: ['ana gomez', null, null, null] });
    try {
        await assert.rejects(
            conReloj(LUNES(17, 50), () => quitarDelHorario({ solicitante: juan, ...pedido })),
            (error) => error.code === 'NO_INSCRIPTO' && error.status === 404
        );
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: el mensaje del bloqueo distingue "por empezar" de "en curso"', async () => {
    const esc = armarEscenario();
    try {
        await assert.rejects(
            conReloj(LUNES(17, 50), () => quitarDelHorario({ solicitante: juan, ...pedido })),
            (error) => /falta muy poco para que empiece/.test(error.message)
        );
        await assert.rejects(
            conReloj(LUNES(18, 10), () => quitarDelHorario({ solicitante: juan, ...pedido })),
            (error) => /ya está en curso/.test(error.message)
        );
    } finally {
        esc.restaurar();
    }
});

test('quitarDelHorario: borrarse de una clase que ya terminó se concreta sin bloqueo', async () => {
    for (const ahora of [LUNES(19, 5), ar(2026, 10, 7, 10)]) {
        const esc = armarEscenario();
        try {
            const r = await conReloj(ahora, () => quitarDelHorario({ solicitante: juan, ...pedido }));
            assert.equal(r.removido, 'juan perez');
            assert.equal(esc.calendario.lunes.tarde[18][0], null);
        } finally {
            esc.restaurar();
        }
    }
});

test('quitarDelHorario: no hay límite de bajas en el mes', async () => {
    const esc = armarEscenario();
    try {
        for (let i = 0; i < 15; i++) {
            esc.calendario.lunes.tarde[18][0] = 'juan perez';
            const r = await conReloj(LUNES(16, 0), () => quitarDelHorario({ solicitante: juan, ...pedido }));
            assert.equal(r.removido, 'juan perez');
            assert.equal(r.bajas, undefined);
        }
    } finally {
        esc.restaurar();
    }
});
