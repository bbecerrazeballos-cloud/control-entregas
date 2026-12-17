// ==========================================================================
//  CONTROL DE ENTREGAS - script.js (Versión Mejorada)
//  Secciones: 1) Configuración  2) Utilidades  3) Acceso a Supabase
//             4) Pantallas (UI)  5) Eventos y flujos
// ==========================================================================

// ##########################  SECCIÓN: config  ##########################

// Esta clave "publishable" es pública por diseño. La seguridad real está en
// las políticas RLS y funciones de supabase_setup.sql, NO en ocultar la clave.
// NUNCA pegues aquí la clave "secret" / "service_role".
const SUPABASE_URL = "https://nahwuotzqxfhxbkoufvo.supabase.co";
const SUPABASE_KEY = "sb_publishable_r6L1GXkQvb8eRgxaN_OzSA_15zrOnaa";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Cliente sin sesión persistente: sirve para que el admin cree cuentas de
// empleados sin cerrar su propia sesión.
function crearClienteAislado() {
    return window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
}

const ZONA_HORARIA = "America/La_Paz";
const CAMPOS_ADMIN = ["llegaron", "listas", "defectuosas", "sucias", "faltan"];
const CAMPOS_EMPLEADO = ["listas", "defectuosas", "sucias", "faltan"];

// ##########################  SECCIÓN: utils  ##########################

function esc(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
}

function num(valor) {
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
}

// Fecha de hoy (AAAA-MM-DD) en hora de Bolivia. Solo para mostrar y filtrar;
// la fecha y hora que se GUARDAN las pone el servidor.
function hoyLocal() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_HORARIA }).format(new Date());
}

function horaActualLocal() {
    return new Date().toLocaleTimeString("es-BO", { timeZone: ZONA_HORARIA, hour12: false });
}

function sumarDias(iso, dias) {
    const d = new Date(iso + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
}

function horaCorta(h) {
    return h ? String(h).slice(0, 8) : "-";
}

function fechaHoraLegible(iso) {
    if (!iso) return "-";
    return new Date(iso).toLocaleString("es-BO", { timeZone: ZONA_HORARIA, hour12: false });
}

function generarClave(texto) {
    return String(texto)
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

// ---------- Mensajes emergentes ----------
function toast(mensaje, tipo = "info") {
    const cont = document.getElementById("toasts");
    if (!cont) return;
    const el = document.createElement("div");
    el.className = `toast toast-${tipo}`;
    el.textContent = mensaje;
    cont.appendChild(el);
    setTimeout(() => el.classList.add("toast-sale"), tipo === "error" ? 6000 : 3500);
    setTimeout(() => el.remove(), tipo === "error" ? 6400 : 3900);
}

// ---------- Exportar a CSV (compatible con Excel en español) ----------
function celdaCSV(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return String(v);
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
}

function descargarCSV(nombreArchivo, encabezados, filas) {
    const lineas = ["sep=;", encabezados.map(celdaCSV).join(";")];
    filas.forEach((f) => lineas.push(f.map(celdaCSV).join(";")));
    const blob = new Blob(["\ufeff" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombreArchivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ##########################  SECCIÓN: api  ##########################

const LIMITE_FILAS = 1000;

const Estado = {
    perfil: null,
    articulos: [],
    perfiles: [],
    datos: { registros: [], asistencias: [], reportes: [], auditoria: [] },
    filtros: { desde: "", hasta: "", empleado: "", articulo: "" },
    limiteAlcanzado: false
};

function traducirError(err) {
    const msg = (err && err.message) || "";
    if (/failed to fetch|networkerror|load failed/i.test(msg)) {
        return "Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.";
    }
    if (err && (err.code === "42501" || /row-level security|permission denied/i.test(msg))) {
        return "No tienes permiso para hacer esta acción.";
    }
    if (err && err.code === "23505") return "Ese registro ya existe.";
    return msg || "Ocurrió un error inesperado.";
}

function desenvolver(respuesta) {
    if (respuesta.error) {
        const e = new Error(traducirError(respuesta.error));
        e.code = respuesta.error.code;
        throw e;
    }
    return respuesta.data;
}

const Api = {
    // ---------- Sesión ----------
    async sesion() {
        const { data } = await db.auth.getSession();
        return data.session;
    },

    async login(email, password) {
        const { data, error } = await db.auth.signInWithPassword({ email, password });
        if (error) {
            if (/invalid login credentials/i.test(error.message)) {
                throw new Error("Correo o contraseña incorrectos.");
            }
            throw new Error(traducirError(error));
        }
        return data;
    },

    logout() {
        return db.auth.signOut();
    },

    async cambiarPassword(password) {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw new Error(traducirError(error));
    },

    async perfil(id) {
        return desenvolver(await db.from("perfiles").select("*").eq("id", id).maybeSingle());
    },

    async articulos() {
        return desenvolver(await db.from("articulos").select("*").order("orden").order("id"));
    },

    // ---------- Datos del administrador ----------
    async cargarAdmin(filtros) {
        const consulta = (tabla) =>
            db.from(tabla).select("*")
                .gte("fecha", filtros.desde).lte("fecha", filtros.hasta)
                .order("fecha", { ascending: false })
                .order("id", { ascending: false })
                .limit(LIMITE_FILAS);

        const resultados = await Promise.all([
            consulta("admin_registros"),
            consulta("empleado_asistencias"),
            consulta("empleado_reportes"),
            db.from("perfiles").select("*").order("nombre"),
            db.from("auditoria").select("*").order("id", { ascending: false }).limit(50)
        ]);
        const [registros, asistencias, reportes, perfiles, auditoria] = resultados.map(desenvolver);
        return { registros, asistencias, reportes, perfiles, auditoria };
    },

    async registrarEntrega(productos, observaciones) {
        desenvolver(await db.rpc("registrar_entrega", {
            p_productos: productos,
            p_observaciones: observaciones || null
        }));
    },

    async anular(tabla, id, motivo) {
        desenvolver(await db.rpc("anular_registro", {
            p_tabla: tabla, p_id: String(id), p_motivo: motivo
        }));
    },

    async cerrarAsistencia(id, horaSalida) {
        desenvolver(await db.rpc("cerrar_asistencia", {
            p_id: String(id),
            p_hora_salida: horaSalida
        }));
    },

    // ---------- Catálogo de artículos ----------
    async crearArticulo(nombre) {
        const clave = generarClave(nombre);
        if (!clave) throw new Error("Escribe un nombre válido para el artículo.");
        const orden = Estado.articulos.reduce((m, a) => Math.max(m, a.orden || 0), 0) + 1;
        desenvolver(await db.from("articulos").insert([{ clave, nombre: nombre.trim(), orden }]));
    },

    async actualizarArticulo(id, cambios) {
        desenvolver(await db.from("articulos").update(cambios).eq("id", id));
    },

    // ---------- Usuarios ----------
    async crearEmpleado({ nombre, email, password }) {
        const cliente = crearClienteAislado();
        const { data, error } = await cliente.auth.signUp({
            email, password, options: { data: { nombre } }
        });
        if (error) throw new Error(traducirError(error));
        if (!data.user || (data.user.identities && data.user.identities.length === 0)) {
            throw new Error("Ese correo ya está registrado.");
        }
        const res = await db.from("perfiles").update({ activo: true }).eq("id", data.user.id);
        desenvolver(res);
    },

    async cambiarActivoPerfil(id, activo) {
        desenvolver(await db.from("perfiles").update({ activo }).eq("id", id));
    },

    // ---------- Empleado ----------
    async estadoHoy() {
        const d = desenvolver(await db.rpc("mi_estado_hoy"));
        return Array.isArray(d) ? (d[0] || null) : (d || null);
    },

    async misReportes() {
        return desenvolver(await db.from("empleado_reportes").select("*")
            .eq("user_id", Estado.perfil.id)
            .order("fecha", { ascending: false })
            .order("id", { ascending: false })
            .limit(60));
    },

    async marcarEntrada() {
        desenvolver(await db.rpc("marcar_entrada"));
    },

    async guardarReporte(productos, observaciones, sinNovedades) {
        desenvolver(await db.rpc("guardar_reporte", {
            p_productos: productos,
            p_observaciones: observaciones || null,
            p_sin_novedades: !!sinNovedades
        }));
    },

    async marcarSalida() {
        desenvolver(await db.rpc("marcar_salida"));
    }
};

// ##########################  SECCIÓN: ui  ##########################

const MAX_REGISTROS_VISIBLES = 100;
const $ = (id) => document.getElementById(id);

const UI = {};

// ---------- Catálogo ----------
UI.nombreArticulo = (clave) => {
    const a = Estado.articulos.find((x) => x.clave === clave);
    return a ? a.nombre : clave;
};

UI.articulosActivos = () => Estado.articulos.filter((a) => a.activo);

UI.clavesVisibles = (claves) => {
    const orden = Estado.articulos.map((a) => a.clave);
    return [...new Set(claves)]
        .filter((k) => !Estado.filtros.articulo || k === Estado.filtros.articulo)
        .sort((a, b) => {
            const ia = orden.indexOf(a), ib = orden.indexOf(b);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });
};

UI.filtrarPorEmpleado = (lista) =>
    Estado.filtros.empleado ? lista.filter((x) => x.user_id === Estado.filtros.empleado) : lista;

// ---------- Formularios con filas dinámicas ----------
UI.pintarFilasFormulario = (tbodyId, campos, prefijo) => {
    const esAdmin = tbodyId === "adminFilas";
    const activos = UI.articulosActivos();
    if (activos.length === 0) {
        $(tbodyId).innerHTML = `<tr><td colspan="${campos.length + (esAdmin ? 2 : 1)}">No hay artículos activos. El administrador debe crear uno.</td></tr>`;
        return;
    }
    $(tbodyId).innerHTML = activos.map((a) => `
        <tr>
            <td><strong>${esc(a.nombre)}</strong></td>
            ${campos.map((c) => `
                <td><input type="number" inputmode="numeric" min="0" step="1" placeholder="0"
                    data-art="${esc(a.clave)}" data-campo="${c}" aria-label="${esc(a.nombre)} ${c}" data-pref="${prefijo}"></td>
            `).join("")}
            ${esAdmin ? `<td data-dif-art="${esc(a.clave)}"><span class="dif-neutra">—</span></td>` : ""}
        </tr>
    `).join("");
    if (esAdmin) UI.actualizarDiferenciasAdmin();
};

// Recalcula en vivo la diferencia Llegaron − (Listas + Defectuosas + Sucias + Faltan)
UI.actualizarDiferenciasAdmin = () => {
    const tbody = $("adminFilas");
    if (!tbody) return;
    tbody.querySelectorAll("td[data-dif-art]").forEach((celda) => {
        const clave = celda.dataset.difArt;
        const vals = {};
        let invalido = false;
        tbody.querySelectorAll(`input[data-art="${CSS.escape(clave)}"]`).forEach((inp) => {
            const crudo = inp.value.trim();
            if (crudo === "") {
                vals[inp.dataset.campo] = 0;
            } else {
                const n = Number(crudo);
                if (!Number.isInteger(n) || n < 0) invalido = true;
                vals[inp.dataset.campo] = Number.isFinite(n) ? n : 0;
            }
        });
        if (invalido) {
            celda.innerHTML = `<span class="chip chip-err">Inválido</span>`;
            return;
        }
        const llegaron = num(vals.llegaron);
        const suma = UI.sumaEstados(vals);
        if (llegaron === 0 && suma === 0) {
            celda.innerHTML = `<span class="dif-neutra">—</span>`;
        } else if (llegaron === suma) {
            celda.innerHTML = `<span class="chip chip-ok">Cuadra</span>`;
        } else if (llegaron > 0) {
            const dif = llegaron - suma;
            celda.innerHTML = `<span class="chip chip-err">${dif > 0 ? "+" + dif : dif}</span>`;
        } else {
            celda.innerHTML = `<span class="chip chip-warn">-${suma}</span>`;
        }
    });
};

UI.leerFormulario = (tbodyId) => {
    const productos = {};
    $(tbodyId).querySelectorAll("input[data-art]").forEach((inp) => {
        const clave = inp.dataset.art;
        const crudo = inp.value.trim();
        let valor = 0;
        if (crudo !== "") {
            valor = Number(crudo);
            if (!Number.isInteger(valor) || valor < 0) {
                inp.focus();
                throw new Error("Las cantidades deben ser números enteros, 0 o mayores.");
            }
        }
        if (!productos[clave]) productos[clave] = {};
        productos[clave][inp.dataset.campo] = valor;
    });
    return productos;
};

UI.sumaEstados = (p) => num(p.listas) + num(p.defectuosas) + num(p.sucias) + num(p.faltan);

// ---------- Filtros del admin ----------
UI.pintarFiltros = () => {
    const f = Estado.filtros;
    $("fDesde").value = f.desde;
    $("fHasta").value = f.hasta;

    $("fEmpleado").innerHTML = `<option value="">Todos</option>` +
        Estado.perfiles.filter((p) => p.rol === "empleado")
            .map((p) => `<option value="${esc(p.id)}">${esc(p.nombre)}${p.activo ? "" : " (inactivo)"}</option>`).join("");
    $("fEmpleado").value = f.empleado;

    $("fArticulo").innerHTML = `<option value="">Todos</option>` +
        Estado.articulos.map((a) => `<option value="${esc(a.clave)}">${esc(a.nombre)}</option>`).join("");
    $("fArticulo").value = f.articulo;
};

// ---------- Cálculos ----------
UI.calcularTotales = (registros) => {
    const t = {};
    const cero = () => ({ llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 });
    registros.filter((r) => !r.anulado).forEach((r) => {
        Object.entries(r.productos || {}).forEach(([clave, p]) => {
            if (!t[clave]) t[clave] = cero();
            CAMPOS_ADMIN.forEach((c) => { t[clave][c] += num(p[c]); });
        });
    });
    return t;
};

UI.calcularConciliacion = (registros, reportes) => {
    const mapa = new Map();
    const fila = (fecha, clave) => {
        const k = `${fecha}|${clave}`;
        if (!mapa.has(k)) {
            mapa.set(k, { fecha, clave, llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0, nRegistros: 0, nReportes: 0 });
        }
        return mapa.get(k);
    };
    registros.filter((r) => !r.anulado).forEach((r) => {
        Object.entries(r.productos || {}).forEach(([clave, p]) => {
            const x = fila(r.fecha, clave);
            x.llegaron += num(p.llegaron);
            x.nRegistros++;
        });
    });
    reportes.filter((r) => !r.anulado).forEach((r) => {
        Object.entries(r.productos || {}).forEach(([clave, p]) => {
            const x = fila(r.fecha, clave);
            CAMPOS_EMPLEADO.forEach((c) => { x[c] += num(p[c]); });
            x.nReportes++;
        });
    });
    const orden = Estado.articulos.map((a) => a.clave);
    return [...mapa.values()]
        .filter((x) => !Estado.filtros.articulo || x.clave === Estado.filtros.articulo)
        .filter((x) => x.llegaron > 0 || x.listas + x.defectuosas + x.sucias + x.faltan > 0)
        .map((x) => {
            const reportado = x.listas + x.defectuosas + x.sucias + x.faltan;
            const diferencia = x.llegaron - reportado;
            let estado, clase;
            if (x.nRegistros === 0) { estado = "Sin registro del admin"; clase = "chip-warn"; }
            else if (x.nReportes === 0) { estado = "Sin reporte de empleados"; clase = "chip-warn"; }
            else if (diferencia === 0) { estado = "Cuadra"; clase = "chip-ok"; }
            else if (diferencia > 0) { estado = `Faltan ${diferencia} por reportar`; clase = "chip-err"; }
            else { estado = `Sobran ${-diferencia}`; clase = "chip-err"; }
            return { ...x, reportado, diferencia, estado, clase };
        })
        .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : orden.indexOf(a.clave) - orden.indexOf(b.clave)));
};

UI.estadoAsistencia = (a) => {
    const hoy = hoyLocal();
    if (String(a.fecha) < hoy) {
        if (!a.salida) return { texto: "Sin salida", clase: "chip-err" };
        if (!a.reporte_completado) return { texto: "Sin reporte", clase: "chip-err" };
        return { texto: "OK", clase: "chip-ok" };
    }
    if (!a.salida) return { texto: "En turno", clase: "chip-info" };
    return { texto: "OK", clase: "chip-ok" };
};

UI.textoSalidaAsistencia = (a) => {
    if (a.salida) return horaCorta(a.salida);
    return String(a.fecha) < hoyLocal() ? "Sin marcar" : "En turno";
};

// ---------- KPIs del admin ----------
UI.pintarKPIs = () => {
    const totales = UI.calcularTotales(Estado.datos.registros);
    const claves = UI.clavesVisibles(Object.keys(totales));
    const sum = { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 };
    claves.forEach((k) => {
        const t = totales[k];
        if (!t) return;
        CAMPOS_ADMIN.forEach((c) => { sum[c] += t[c]; });
    });

    const pctListas = sum.llegaron > 0 ? `${Math.round((sum.listas / sum.llegaron) * 100)}% del total` : "Sin entregas en el rango";
    const inc = sum.defectuosas + sum.sucias;

    const hoy = hoyLocal();
    const empActivos = Estado.perfiles.filter((p) => p.rol === "empleado" && p.activo).length;
    const asistHoy = Estado.datos.asistencias.filter((a) => String(a.fecha) === hoy);
    const enTurno = asistHoy.filter((a) => a.entrada && !a.salida).length;
    const terminaron = asistHoy.filter((a) => a.entrada && a.salida).length;

    const subTurno = (Estado.filtros.desde <= hoy && Estado.filtros.hasta >= hoy)
        ? `${terminaron} finalizado(s) · ${empActivos} activo(s)`
        : "Rango no incluye hoy";

    $("kpisAdmin").innerHTML = `
        <div class="kpi-card kpi-info">
            <span class="kpi-etiqueta">Total llegaron</span>
            <span class="kpi-valor">${sum.llegaron}</span>
            <span class="kpi-sub">${Estado.filtros.articulo ? esc(UI.nombreArticulo(Estado.filtros.articulo)) : "Todos los artículos"}</span>
        </div>
        <div class="kpi-card kpi-ok">
            <span class="kpi-etiqueta">Listas</span>
            <span class="kpi-valor">${sum.listas}</span>
            <span class="kpi-sub">${esc(pctListas)}</span>
        </div>
        <div class="kpi-card ${inc > 0 ? "kpi-warn" : "kpi-ok"}">
            <span class="kpi-etiqueta">Defectuosas / Sucias</span>
            <span class="kpi-valor">${inc}</span>
            <span class="kpi-sub">${sum.defectuosas} def. · ${sum.sucias} sucias</span>
        </div>
        <div class="kpi-card ${sum.faltan > 0 ? "kpi-err" : "kpi-ok"}">
            <span class="kpi-etiqueta">Faltantes</span>
            <span class="kpi-valor">${sum.faltan}</span>
            <span class="kpi-sub">${sum.faltan > 0 ? "Requiere seguimiento" : "Sin faltantes"}</span>
        </div>
        <div class="kpi-card kpi-info">
            <span class="kpi-etiqueta">En turno hoy</span>
            <span class="kpi-valor">${enTurno}</span>
            <span class="kpi-sub">${esc(subTurno)}</span>
        </div>
    `;
};

// ---------- Tablas del admin ----------
UI.pintarTotales = () => {
    const totales = UI.calcularTotales(Estado.datos.registros);
    const claves = UI.clavesVisibles([
        ...UI.articulosActivos().map((a) => a.clave),
        ...Object.keys(totales)
    ]);
    if (claves.length === 0) {
        $("tablaTotalesAdmin").innerHTML = `<tr><td colspan="7">Sin datos.</td></tr>`;
        return;
    }
    $("tablaTotalesAdmin").innerHTML = claves.map((k) => {
        const t = totales[k] || { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 };
        const dif = t.llegaron - (t.listas + t.defectuosas + t.sucias + t.faltan);
        return `
            <tr>
                <td><strong>${esc(UI.nombreArticulo(k))}</strong></td>
                <td>${t.llegaron}</td><td>${t.listas}</td><td>${t.defectuosas}</td>
                <td>${t.sucias}</td><td>${t.faltan}</td>
                <td><span class="chip ${dif === 0 ? "chip-ok" : "chip-err"}">${dif}</span></td>
            </tr>`;
    }).join("");
};

UI.pintarConciliacion = () => {
    const filas = UI.calcularConciliacion(Estado.datos.registros, Estado.datos.reportes);
    UI.conciliacionActual = filas;
    $("notaConc").classList.toggle("oculto", !Estado.filtros.empleado);
    if (filas.length === 0) {
        $("tablaConciliacion").innerHTML = `<tr><td colspan="10">Sin datos en este rango.</td></tr>`;
        return;
    }
    const visibles = filas.slice(0, MAX_REGISTROS_VISIBLES * 3);
    $("tablaConciliacion").innerHTML = visibles.map((x) => `
        <tr>
            <td>${esc(x.fecha)}</td>
            <td><strong>${esc(UI.nombreArticulo(x.clave))}</strong></td>
            <td>${x.llegaron}</td><td>${x.listas}</td><td>${x.defectuosas}</td>
            <td>${x.sucias}</td><td>${x.faltan}</td><td>${x.reportado}</td>
            <td>${x.diferencia}</td>
            <td><span class="chip ${x.clase}">${esc(x.estado)}</span></td>
        </tr>`).join("") +
        (filas.length > visibles.length
            ? `<tr><td colspan="10">Mostrando ${visibles.length} de ${filas.length}. Acota las fechas o exporta a CSV.</td></tr>` : "");
};

UI.pintarAsistencia = () => {
    const lista = UI.filtrarPorEmpleado(Estado.datos.asistencias);
    UI.asistenciaActual = lista;
    if (lista.length === 0) {
        $("tablaAsistenciaAdmin").innerHTML = `<tr><td colspan="7">No hay asistencias en este rango.</td></tr>`;
        return;
    }
    const visibles = lista.slice(0, MAX_REGISTROS_VISIBLES);
    $("tablaAsistenciaAdmin").innerHTML = visibles.map((a) => {
        const e = UI.estadoAsistencia(a);
        const textoSalida = UI.textoSalidaAsistencia(a);
        const accion = a.salida
            ? "—"
            : `<button type="button" class="btn btn-claro btn-mini" data-cerrar-turno="${esc(a.id)}" data-emp="${esc(a.nombre)}" data-fecha="${esc(a.fecha)}">Cerrar turno</button>`;
        return `
            <tr>
                <td>${esc(a.fecha)}</td>
                <td>${esc(a.nombre)}</td>
                <td>${esc(horaCorta(a.entrada))}</td>
                <td>${a.reporte_completado ? "Completado" : "Pendiente"}</td>
                <td>${esc(textoSalida)}</td>
                <td><span class="chip ${e.clase}">${e.texto}</span></td>
                <td>${accion}</td>
            </tr>`;
    }).join("") +
        (lista.length > visibles.length
            ? `<tr><td colspan="7">Mostrando ${visibles.length} de ${lista.length}. Acota las fechas o exporta a CSV.</td></tr>` : "");
};

UI.filasDeRegistro = (reg, columnas, conEmpleado, tabla) => {
    const claves = UI.clavesVisibles(Object.keys(reg.productos || {}));
    if (claves.length === 0) return "";
    const n = claves.length;
    const clase = reg.anulado ? ' class="anulado"' : "";
    const nota = reg.anulado
        ? `<br><small>Anulado: ${esc(reg.anulado_motivo || "")}</small>` : "";
    const sin = reg.sin_novedades ? `<span class="chip chip-info">Sin novedades</span> ` : "";
    return claves.map((k, i) => {
        const p = reg.productos[k] || {};
        const celdasNum = columnas.map((c) => `<td>${num(p[c])}</td>`).join("");
        const cabeza = i === 0 ? `<td rowspan="${n}">${esc(reg.fecha)} ${esc(horaCorta(reg.hora))}</td>` : "";
        const emp = conEmpleado && i === 0 ? `<td rowspan="${n}">${esc(reg.nombre)}</td>` : "";
        const cola = i === 0
            ? `<td rowspan="${n}">${sin}${esc(reg.observaciones || "")}${nota}</td>
               <td rowspan="${n}">${reg.anulado ? "—" :
                    `<button type="button" class="btn btn-peligro btn-mini" data-anular="${tabla}" data-id="${esc(reg.id)}">Anular</button>`}</td>`
            : "";
        return `<tr${clase}>${cabeza}${emp}<td><strong>${esc(UI.nombreArticulo(k))}</strong></td>${celdasNum}${cola}</tr>`;
    }).join("");
};

UI.pintarRegistrosAdmin = () => {
    const lista = Estado.datos.registros;
    if (lista.length === 0) {
        $("tablaRegistrosAdmin").innerHTML = `<tr><td colspan="9">No hay registros en este rango.</td></tr>`;
        return;
    }
    const visibles = lista.slice(0, MAX_REGISTROS_VISIBLES);
    $("tablaRegistrosAdmin").innerHTML = visibles
        .map((r) => UI.filasDeRegistro(r, CAMPOS_ADMIN, false, "admin_registros")).join("") +
        (lista.length > visibles.length
            ? `<tr><td colspan="9">Mostrando ${visibles.length} de ${lista.length}. Acota las fechas o exporta a CSV.</td></tr>` : "");
};

UI.pintarReportesEmpleados = () => {
    const lista = UI.filtrarPorEmpleado(Estado.datos.reportes);
    if (lista.length === 0) {
        $("tablaReportesEmpleadosAdmin").innerHTML = `<tr><td colspan="9">No hay reportes en este rango.</td></tr>`;
        return;
    }
    const visibles = lista.slice(0, MAX_REGISTROS_VISIBLES);
    $("tablaReportesEmpleadosAdmin").innerHTML = visibles
        .map((r) => UI.filasDeRegistro(r, CAMPOS_EMPLEADO, true, "empleado_reportes")).join("") +
        (lista.length > visibles.length
            ? `<tr><td colspan="9">Mostrando ${visibles.length} de ${lista.length}. Acota las fechas o exporta a CSV.</td></tr>` : "");
};

// ---------- Alertas ----------
UI.pintarAlertas = () => {
    const items = [];
    const hoy = hoyLocal();
    const asist = UI.filtrarPorEmpleado(Estado.datos.asistencias);

    asist.filter((a) => String(a.fecha) < hoy && !a.salida).slice(0, 8)
        .forEach((a) => items.push({ clase: "chip-err", texto: `${a.nombre}: no marcó salida el ${a.fecha}` }));
    asist.filter((a) => String(a.fecha) < hoy && !a.reporte_completado).slice(0, 8)
        .forEach((a) => items.push({ clase: "chip-err", texto: `${a.nombre}: no entregó reporte el ${a.fecha}` }));

    if (Estado.filtros.desde <= hoy && Estado.filtros.hasta >= hoy) {
        const conEntrada = new Set(Estado.datos.asistencias.filter((a) => String(a.fecha) === hoy).map((a) => a.user_id));
        const faltan = Estado.perfiles
            .filter((p) => p.rol === "empleado" && p.activo && !conEntrada.has(p.id))
            .filter((p) => !Estado.filtros.empleado || p.id === Estado.filtros.empleado)
            .map((p) => p.nombre);
        if (faltan.length) items.push({ clase: "chip-warn", texto: `Aún sin marcar entrada hoy: ${faltan.join(", ")}` });
    }

    const noCuadran = UI.calcularConciliacion(Estado.datos.registros, Estado.datos.reportes)
        .filter((x) => x.estado !== "Cuadra").length;
    if (noCuadran) items.push({ clase: "chip-warn", texto: `${noCuadran} combinación(es) día/artículo no cuadran en la conciliación` });

    $("alertasAdmin").innerHTML = items.length === 0
        ? `<p class="chip chip-ok">Sin alertas en este rango.</p>`
        : `<ul class="alertas">${items.map((i) => `<li><span class="chip ${i.clase}">${esc(i.texto)}</span></li>`).join("")}</ul>`;
};

// ---------- Gráfico de barras ----------
UI.pintarGrafico = () => {
    const totales = UI.calcularTotales(Estado.datos.registros);
    const claves = UI.clavesVisibles(Object.keys(totales));
    if (claves.length === 0) {
        $("graficoBarras").innerHTML = `<p class="subtitulo">Sin datos en este rango.</p>`;
        return;
    }
    const max = Math.max(1, ...claves.flatMap((k) => [totales[k].defectuosas, totales[k].faltan]));
    const fila = (etq, valor, clase) => `
        <div class="barra-fila">
            <span class="barra-etq">${esc(etq)}</span>
            <div class="barra-pista"><div class="barra ${clase}" style="width:${(valor / max) * 100}%"></div></div>
            <span class="barra-valor">${valor}</span>
        </div>`;
    $("graficoBarras").innerHTML = `
        <div class="leyenda"><span><i class="punto def"></i>Defectuosas</span><span><i class="punto fal"></i>Faltan</span></div>
        ${claves.map((k) => `
            <div class="barra-grupo">
                <strong>${esc(UI.nombreArticulo(k))}</strong>
                ${fila("Defectuosas", totales[k].defectuosas, "def")}
                ${fila("Faltan", totales[k].faltan, "fal")}
            </div>`).join("")}`;
};

// ---------- Configuración ----------
UI.pintarArticulos = () => {
    $("tablaArticulos").innerHTML = Estado.articulos.map((a) => `
        <tr>
            <td><input type="text" class="input-tabla" maxlength="40" value="${esc(a.nombre)}" data-nombre-art="${esc(a.id)}" aria-label="Nombre del artículo"></td>
            <td><span class="chip ${a.activo ? "chip-ok" : "chip-warn"}">${a.activo ? "Activo" : "Desactivado"}</span></td>
            <td class="acciones-celda">
                <button type="button" class="btn btn-claro btn-mini" data-guardar-art="${esc(a.id)}">Guardar nombre</button>
                <button type="button" class="btn btn-claro btn-mini" data-toggle-art="${esc(a.id)}" data-activo="${a.activo}">${a.activo ? "Desactivar" : "Activar"}</button>
            </td>
        </tr>`).join("") || `<tr><td colspan="3">Sin artículos.</td></tr>`;
};

UI.pintarUsuarios = () => {
    const yo = Estado.perfil.id;
    $("tablaUsuarios").innerHTML = Estado.perfiles.map((p) => `
        <tr>
            <td>${esc(p.nombre)}</td>
            <td>${esc(p.email || "-")}</td>
            <td>${p.rol === "admin" ? "Administrador" : "Empleado"}</td>
            <td><span class="chip ${p.activo ? "chip-ok" : "chip-warn"}">${p.activo ? "Activo" : "Inactivo"}</span></td>
            <td>${p.id === yo ? "—" :
                `<button type="button" class="btn btn-claro btn-mini" data-toggle-user="${esc(p.id)}" data-activo="${p.activo}">${p.activo ? "Desactivar" : "Activar"}</button>`}</td>
        </tr>`).join("") || `<tr><td colspan="5">Sin usuarios.</td></tr>`;
};

UI.pintarAuditoria = () => {
    const nombres = new Map(Estado.perfiles.map((p) => [p.id, p.nombre]));
    const rotulo = { INSERT: "Creó", UPDATE: "Modificó", DELETE: "Eliminó" };
    $("tablaAuditoria").innerHTML = Estado.datos.auditoria.map((a) => `
        <tr>
            <td>${esc(fechaHoraLegible(a.creado_en))}</td>
            <td>${esc(a.tabla)}</td>
            <td>${esc(rotulo[a.operacion] || a.operacion)}</td>
            <td>${esc(nombres.get(a.usuario_id) || "Sistema")}</td>
            <td>${esc(a.registro_id || "-")}</td>
            <td><button type="button" class="btn btn-claro btn-mini" data-ver-aud="${esc(a.id)}">Ver detalle</button></td>
        </tr>`).join("") || `<tr><td colspan="6">Sin movimientos.</td></tr>`;
};

UI.mostrarDetalleAuditoria = (item) => {
    const nombres = new Map(Estado.perfiles.map((p) => [p.id, p.nombre]));
    const rotulo = { INSERT: "Creó", UPDATE: "Modificó", DELETE: "Eliminó" };
    const usuario = nombres.get(item.usuario_id) || "Sistema";

    $("audTitulo").textContent = `${rotulo[item.operacion] || item.operacion} en ${item.tabla}`;
    $("audMeta").textContent = `${fechaHoraLegible(item.creado_en)} · Usuario: ${usuario} · Registro #${item.registro_id || "-"}`;

    let resumen = "";
    if (item.antes && item.despues && typeof item.antes === "object" && typeof item.despues === "object") {
        const claves = [...new Set([...Object.keys(item.antes), ...Object.keys(item.despues)])];
        const cambiados = claves.filter((k) => JSON.stringify(item.antes[k]) !== JSON.stringify(item.despues[k]));
        resumen = cambiados.length
            ? `Campos modificados: ${cambiados.join(", ")}`
            : "Sin diferencias detectadas en los campos.";
    } else if (item.operacion === "INSERT") {
        resumen = "Registro nuevo creado.";
    } else if (item.operacion === "DELETE") {
        resumen = "Registro eliminado.";
    }
    $("audResumen").textContent = resumen;
    $("audAntes").textContent = item.antes ? JSON.stringify(item.antes, null, 2) : "(Sin estado anterior)";
    $("audDespues").textContent = item.despues ? JSON.stringify(item.despues, null, 2) : "(Sin estado posterior)";

    $("dlgAuditoria").showModal();
};

// ---------- Panel completo del admin ----------
UI.pintarAdmin = () => {
    UI.pintarFiltros();
    UI.pintarKPIs();
    UI.pintarAlertas();
    UI.pintarTotales();
    UI.pintarConciliacion();
    UI.pintarGrafico();
    UI.pintarAsistencia();
    UI.pintarRegistrosAdmin();
    UI.pintarReportesEmpleados();
    UI.pintarArticulos();
    UI.pintarUsuarios();
    UI.pintarAuditoria();

    const lleno = Object.values(Estado.datos).some((l) => l.length >= LIMITE_FILAS);
    const aviso = $("avisoLimite");
    aviso.classList.toggle("oculto", !lleno);
    aviso.textContent = lleno
        ? `Se muestran como máximo ${LIMITE_FILAS} filas por tabla. Acota el rango de fechas para ver todo.` : "";
};

UI.cargandoAdmin = (mensaje = "Cargando datos...") => {
    [["tablaTotalesAdmin", 7], ["tablaConciliacion", 10], ["tablaAsistenciaAdmin", 7],
     ["tablaRegistrosAdmin", 9], ["tablaReportesEmpleadosAdmin", 9]]
        .forEach(([id, cols]) => { $(id).innerHTML = `<tr><td colspan="${cols}">${esc(mensaje)}</td></tr>`; });
};

UI.errorAdmin = (mensaje) => {
    [["tablaTotalesAdmin", 7], ["tablaConciliacion", 10], ["tablaAsistenciaAdmin", 7],
     ["tablaRegistrosAdmin", 9], ["tablaReportesEmpleadosAdmin", 9]]
        .forEach(([id, cols]) => {
            $(id).innerHTML = `<tr><td colspan="${cols}">No se pudieron cargar los datos: ${esc(mensaje)}
                <button type="button" class="btn btn-claro btn-mini" data-reintentar="1">Reintentar</button></td></tr>`;
        });
};

// ---------- Panel del empleado ----------
UI.pintarEmpleado = (asistencia, reportes) => {
    const btnEntrada = $("btnEntrada"), btnSalida = $("btnSalida");
    const btnGuardar = $("btnGuardarReporteEmp");
    const campos = document.querySelectorAll("#formEmpleado input, #formEmpleado textarea");
    const estado = $("estadoJornada");

    const bloquearForm = (bloqueado) => campos.forEach((c) => { c.disabled = bloqueado; });

    if (!asistencia) {
        estado.textContent = "Aún no has marcado tu entrada hoy. Haz clic en 'Marcar Entrada' para iniciar tu jornada.";
        btnEntrada.disabled = false; btnSalida.disabled = true; btnGuardar.disabled = true;
        bloquearForm(true);
    } else if (asistencia.entrada && !asistencia.reporte_completado) {
        estado.textContent = `Entrada marcada a las ${horaCorta(asistencia.entrada)}. Antes de marcar tu salida, registra el estado de las prendas.`;
        btnEntrada.disabled = true; btnSalida.disabled = true; btnGuardar.disabled = false;
        bloquearForm(false);
    } else if (asistencia.entrada && asistencia.reporte_completado && !asistencia.salida) {
        estado.textContent = `Entrada: ${horaCorta(asistencia.entrada)} | Reporte guardado. Ya puedes marcar tu salida.`;
        btnEntrada.disabled = true; btnSalida.disabled = false; btnGuardar.disabled = true;
        bloquearForm(true);
    } else {
        estado.textContent = `Jornada finalizada hoy. Entrada: ${horaCorta(asistencia.entrada)} | Salida: ${horaCorta(asistencia.salida)}.`;
        btnEntrada.disabled = true; btnSalida.disabled = true; btnGuardar.disabled = true;
        bloquearForm(true);
    }

    const tbody = $("tablaMiHistorialEmp");
    if (reportes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7">Todavía no has enviado ningún reporte.</td></tr>`;
        return;
    }
    tbody.innerHTML = reportes.map((rep) => {
        const claves = Object.keys(rep.productos || {});
        const n = claves.length || 1;
        const clase = rep.anulado ? ' class="anulado"' : "";
        const nota = rep.anulado ? `<br><small>Anulado: ${esc(rep.anulado_motivo || "")}</small>` : "";
        const sin = rep.sin_novedades ? `<span class="chip chip-info">Sin novedades</span> ` : "";
        return claves.map((k, i) => {
            const p = rep.productos[k];
            return `<tr${clase}>
                ${i === 0 ? `<td rowspan="${n}">${esc(rep.fecha)} ${esc(horaCorta(rep.hora))}</td>` : ""}
                <td><strong>${esc(UI.nombreArticulo(k))}</strong></td>
                <td>${num(p.listas)}</td><td>${num(p.defectuosas)}</td><td>${num(p.sucias)}</td><td>${num(p.faltan)}</td>
                ${i === 0 ? `<td rowspan="${n}">${sin}${esc(rep.observaciones || "")}${nota}</td>` : ""}
            </tr>`;
        }).join("");
    }).join("");
};

// ---------- Diálogo de motivo ----------
UI.pedirMotivo = (titulo) => new Promise((resolver) => {
    const dlg = $("dlgMotivo");
    $("motivoTitulo").textContent = titulo;
    $("motivoTexto").value = "";
    let resuelto = false;
    const terminar = (valor) => {
        if (resuelto) return;
        resuelto = true;
        $("formMotivo").removeEventListener("submit", alEnviar);
        $("btnMotivoCancelar").removeEventListener("click", alCancelar);
        dlg.removeEventListener("close", alCerrar);
        if (dlg.open) dlg.close();
        resolver(valor);
    };
    const alEnviar = (e) => {
        e.preventDefault();
        const motivo = $("motivoTexto").value.trim();
        if (motivo.length < 3) { toast("Escribe el motivo (mínimo 3 letras).", "error"); return; }
        terminar(motivo);
    };
    const alCancelar = () => terminar(null);
    const alCerrar = () => terminar(null);
    $("formMotivo").addEventListener("submit", alEnviar);
    $("btnMotivoCancelar").addEventListener("click", alCancelar);
    dlg.addEventListener("close", alCerrar);
    dlg.showModal();
    $("motivoTexto").focus();
});

// ---------- Diálogo de cierre manual de turno ----------
UI.pedirHoraCierre = (nombre, fecha) => new Promise((resolver) => {
    const dlg = $("dlgCerrarTurno");
    $("cerrarTurnoInfo").textContent = `Empleado: ${nombre} · Fecha: ${fecha}`;
    $("horaCierre").value = fecha === hoyLocal() ? horaActualLocal().slice(0, 8) : "18:00:00";
    let resuelto = false;
    const terminar = (valor) => {
        if (resuelto) return;
        resuelto = true;
        $("formCerrarTurno").removeEventListener("submit", alEnviar);
        $("btnCerrarTurnoCancelar").removeEventListener("click", alCancelar);
        dlg.removeEventListener("close", alCerrar);
        if (dlg.open) dlg.close();
        resolver(valor);
    };
    const alEnviar = (e) => {
        e.preventDefault();
        let hora = $("horaCierre").value.trim();
        if (!hora) { toast("Elige una hora de salida.", "error"); return; }
        if (hora.length === 5) hora += ":00";
        terminar(hora);
    };
    const alCancelar = () => terminar(null);
    const alCerrar = () => terminar(null);
    $("formCerrarTurno").addEventListener("submit", alEnviar);
    $("btnCerrarTurnoCancelar").addEventListener("click", alCancelar);
    dlg.addEventListener("close", alCerrar);
    dlg.showModal();
    $("horaCierre").focus();
});

// ---------- Exportar CSV ----------
UI.exportarConciliacion = () => {
    descargarCSV(`conciliacion_${Estado.filtros.desde}_a_${Estado.filtros.hasta}.csv`,
        ["Fecha", "Artículo", "Llegaron (admin)", "Listas", "Defectuosas", "Sucias", "Faltan", "Reportado", "Diferencia", "Estado"],
        (UI.conciliacionActual || []).map((x) => [x.fecha, UI.nombreArticulo(x.clave), x.llegaron, x.listas, x.defectuosas, x.sucias, x.faltan, x.reportado, x.diferencia, x.estado]));
};

UI.exportarAsistencia = () => {
    descargarCSV(`asistencia_${Estado.filtros.desde}_a_${Estado.filtros.hasta}.csv`,
        ["Fecha", "Empleado", "Entrada", "Reporte", "Salida", "Estado"],
        (UI.asistenciaActual || []).map((a) => [a.fecha, a.nombre, horaCorta(a.entrada),
            a.reporte_completado ? "Completado" : "Pendiente", a.salida ? horaCorta(a.salida) : UI.textoSalidaAsistencia(a), UI.estadoAsistencia(a).texto]));
};

UI.exportarRegistros = () => {
    const filas = [];
    Estado.datos.registros.forEach((r) => {
        UI.clavesVisibles(Object.keys(r.productos || {})).forEach((k) => {
            const p = r.productos[k];
            filas.push([r.fecha, horaCorta(r.hora), UI.nombreArticulo(k), ...CAMPOS_ADMIN.map((c) => num(p[c])),
                r.observaciones || "", r.anulado ? `Anulado: ${r.anulado_motivo || ""}` : ""]);
        });
    });
    descargarCSV(`registros_admin_${Estado.filtros.desde}_a_${Estado.filtros.hasta}.csv`,
        ["Fecha", "Hora", "Artículo", "Llegaron", "Listas", "Defectuosas", "Sucias", "Faltan", "Observaciones", "Anulación"], filas);
};

UI.exportarReportes = () => {
    const filas = [];
    UI.filtrarPorEmpleado(Estado.datos.reportes).forEach((r) => {
        UI.clavesVisibles(Object.keys(r.productos || {})).forEach((k) => {
            const p = r.productos[k];
            filas.push([r.fecha, horaCorta(r.hora), r.nombre, UI.nombreArticulo(k), ...CAMPOS_EMPLEADO.map((c) => num(p[c])),
                r.sin_novedades ? "Sí" : "No", r.observaciones || "", r.anulado ? `Anulado: ${r.anulado_motivo || ""}` : ""]);
        });
    });
    descargarCSV(`reportes_empleados_${Estado.filtros.desde}_a_${Estado.filtros.hasta}.csv`,
        ["Fecha", "Hora", "Empleado", "Artículo", "Listas", "Defectuosas", "Sucias", "Faltan", "Sin novedades", "Observaciones", "Anulación"], filas);
};

// ##########################  SECCIÓN: app  ##########################

let advertenciaAdminConfirmada = false;

document.addEventListener("DOMContentLoaded", iniciar);

async function iniciar() {
    enlazarEventos();
    db.auth.onAuthStateChange((evento) => {
        if (evento === "SIGNED_OUT") mostrarLogin();
    });
    try {
        const sesion = await Api.sesion();
        if (sesion) await entrar(sesion.user);
        else mostrarLogin();
    } catch (err) {
        mostrarLogin();
        toast(err.message, "error");
    }
}

// ---------- Sesión ----------
function mostrarLogin() {
    Estado.perfil = null;
    $("appSection").classList.add("oculto");
    $("loginSection").classList.remove("oculto");
    $("formLogin").reset();
}

async function entrar(user) {
    const perfil = await Api.perfil(user.id);
    if (!perfil || !perfil.activo) {
        await Api.logout();
        mostrarLogin();
        $("errorLogin").textContent = perfil
            ? "Tu cuenta aún no está activa. Pide al administrador que la active."
            : "Tu usuario no tiene perfil. Contacta al administrador.";
        return;
    }
    Estado.perfil = perfil;
    Estado.articulos = await Api.articulos();

    $("loginSection").classList.add("oculto");
    $("appSection").classList.remove("oculto");
    $("fechaActual").textContent = `Fecha: ${hoyLocal()}`;
    $("infoUsuario").textContent = `${perfil.nombre} (${perfil.rol})`;

    if (perfil.rol === "admin") {
        $("tituloPanel").textContent = "Panel de Administrador";
        $("adminSection").classList.remove("oculto");
        $("empleadoSection").classList.add("oculto");
        UI.pintarFilasFormulario("adminFilas", CAMPOS_ADMIN, "adm");
        const hoy = hoyLocal();
        Estado.filtros = { desde: sumarDias(hoy, -30), hasta: hoy, empleado: "", articulo: "" };
        await cargarAdmin();
    } else {
        $("tituloPanel").textContent = "Panel de Empleado";
        $("empleadoSection").classList.remove("oculto");
        $("adminSection").classList.add("oculto");
        UI.pintarFilasFormulario("empFilas", CAMPOS_EMPLEADO, "emp");
        await cargarEmpleado();
    }
}

// ---------- Carga de datos ----------
async function cargarAdmin() {
    UI.cargandoAdmin();
    try {
        const d = await Api.cargarAdmin(Estado.filtros);
        Estado.datos = { registros: d.registros, asistencias: d.asistencias, reportes: d.reportes, auditoria: d.auditoria };
        Estado.perfiles = d.perfiles;
        UI.pintarAdmin();
    } catch (err) {
        UI.errorAdmin(err.message);
        toast(err.message, "error");
    }
}

async function cargarEmpleado() {
    $("estadoJornada").textContent = "Consultando estado de tu jornada...";
    try {
        const [asistencia, reportes] = await Promise.all([Api.estadoHoy(), Api.misReportes()]);
        UI.pintarEmpleado(asistencia, reportes);
    } catch (err) {
        $("estadoJornada").textContent = "No se pudo consultar tu jornada: " + err.message;
        toast(err.message, "error");
    }
}

async function ejecutar(boton, accion, mensajeOk) {
    if (boton) boton.disabled = true;
    try {
        await accion();
        if (mensajeOk) toast(mensajeOk, "ok");
        return true;
    } catch (err) {
        toast(err.message, "error");
        return false;
    } finally {
        if (boton) boton.disabled = false;
    }
}

// ---------- Eventos ----------
function enlazarEventos() {
    // Login
    $("formLogin").addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = $("email").value.trim();
        const password = $("password").value;
        const error = $("errorLogin");
        error.textContent = "";
        if (!email || !password) { error.textContent = "Escribe tu correo y contraseña."; return; }
        $("btnLogin").disabled = true;
        try {
            const { user } = await Api.login(email, password);
            await entrar(user);
        } catch (err) {
            error.textContent = err.message;
        } finally {
            $("btnLogin").disabled = false;
        }
    });

    // Barra superior: Actualizar sin perder pestaña ni filtros
    $("btnActualizar").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        if (!Estado.perfil) return;
        $("fechaActual").textContent = `Fecha: ${hoyLocal()}`;
        await ejecutar(btn, async () => {
            Estado.articulos = await Api.articulos();
            if (Estado.perfil.rol === "admin") {
                const hayDatosSinGuardar = [...document.querySelectorAll("#adminFilas input")]
                    .some((inp) => inp.value.trim() !== "");
                if (!hayDatosSinGuardar) {
                    UI.pintarFilasFormulario("adminFilas", CAMPOS_ADMIN, "adm");
                }
                await cargarAdmin();
            } else {
                const hayDatosEmp = [...document.querySelectorAll("#empFilas input")]
                    .some((inp) => inp.value.trim() !== "");
                if (!hayDatosEmp) {
                    UI.pintarFilasFormulario("empFilas", CAMPOS_EMPLEADO, "emp");
                }
                await cargarEmpleado();
            }
        }, "Datos actualizados.");
    });

    // Barra superior: Cambiar contraseña propia
    $("btnCambiarPass").addEventListener("click", () => {
        $("formPassword").reset();
        $("dlgPassword").showModal();
        $("passNueva").focus();
    });
    $("btnPassCancelar").addEventListener("click", () => $("dlgPassword").close());
    $("formPassword").addEventListener("submit", async (e) => {
        e.preventDefault();
        const nueva = $("passNueva").value;
        const conf = $("passConfirmar").value;
        if (nueva.length < 8) { toast("La nueva contraseña debe tener al menos 8 caracteres.", "error"); return; }
        if (nueva !== conf) { toast("Las contraseñas no coinciden.", "error"); return; }
        const ok = await ejecutar($("btnGuardarPass"), () => Api.cambiarPassword(nueva), "Contraseña actualizada correctamente.");
        if (ok) {
            $("formPassword").reset();
            $("dlgPassword").close();
        }
    });

    // Cerrar visor de auditoría
    $("btnAudCerrar").addEventListener("click", () => $("dlgAuditoria").close());

    $("btnCerrarSesion").addEventListener("click", async () => {
        await Api.logout();
        mostrarLogin();
    });

    // Pestañas del admin
    $("tabsAdmin").addEventListener("click", (e) => {
        const tab = e.target.closest(".tab");
        if (!tab) return;
        document.querySelectorAll("#tabsAdmin .tab").forEach((t) => t.classList.toggle("activa", t === tab));
        document.querySelectorAll("[data-panel]").forEach((p) =>
            p.classList.toggle("oculto", p.dataset.panel !== tab.dataset.tab));
    });

    // Filtros
    $("btnAplicar").addEventListener("click", async () => {
        const desde = $("fDesde").value, hasta = $("fHasta").value;
        if (!desde || !hasta) { toast("Elige las fechas Desde y Hasta.", "error"); return; }
        if (desde > hasta) { toast("La fecha Desde no puede ser posterior a Hasta.", "error"); return; }
        Estado.filtros = { desde, hasta, empleado: $("fEmpleado").value, articulo: $("fArticulo").value };
        await cargarAdmin();
    });
    $("btnReset").addEventListener("click", async () => {
        const hoy = hoyLocal();
        Estado.filtros = { desde: sumarDias(hoy, -30), hasta: hoy, empleado: "", articulo: "" };
        await cargarAdmin();
    });

    // Exportar
    $("btnExpConc").addEventListener("click", UI.exportarConciliacion);
    $("btnExpAsist").addEventListener("click", UI.exportarAsistencia);
    $("btnExpRegistros").addEventListener("click", UI.exportarRegistros);
    $("btnExpReportes").addEventListener("click", UI.exportarReportes);

    // Clics delegados
    document.addEventListener("click", alHacerClic);

    // Formulario del admin: registrar entrega + cálculo en vivo
    $("formAdmin").addEventListener("input", () => {
        advertenciaAdminConfirmada = false;
        $("btnGuardarAdmin").textContent = "Agregar registro del Admin";
        $("msgAdmin").textContent = "";
        $("msgAdmin").className = "mensaje-exito";
        UI.actualizarDiferenciasAdmin();
    });
    $("formAdmin").addEventListener("submit", guardarRegistroAdmin);

    // Empleado
    $("btnEntrada").addEventListener("click", async (e) => {
        await ejecutar(e.currentTarget, () => Api.marcarEntrada(), "Entrada registrada.");
        await cargarEmpleado();
    });
    $("btnSalida").addEventListener("click", async (e) => {
        await ejecutar(e.currentTarget, () => Api.marcarSalida(), "Salida registrada. ¡Buen descanso!");
        await cargarEmpleado();
    });
    $("chkSinNovedades").addEventListener("change", (e) => {
        document.querySelectorAll("#empFilas input").forEach((inp) => {
            inp.disabled = e.target.checked;
            if (e.target.checked) inp.value = "";
        });
    });
    $("formEmpleado").addEventListener("submit", guardarReporteEmpleado);

    // Configuración del admin
    $("formArticulo").addEventListener("submit", async (e) => {
        e.preventDefault();
        const nombre = $("nuevoArticulo").value.trim();
        if (nombre.length < 2) { toast("Escribe el nombre del artículo.", "error"); return; }
        const ok = await ejecutar(e.submitter, () => Api.crearArticulo(nombre), "Artículo agregado.");
        if (ok) { $("nuevoArticulo").value = ""; await recargarCatalogo(); }
    });
    $("formUsuario").addEventListener("submit", crearUsuario);
}

async function alHacerClic(e) {
    const t = e.target.closest("button");
    if (!t) return;

    if (t.dataset.reintentar) { await cargarAdmin(); return; }

    if (t.dataset.anular) {
        const motivo = await UI.pedirMotivo(
            t.dataset.anular === "admin_registros" ? "Anular registro del administrador" : "Anular reporte de empleado");
        if (!motivo) return;
        const ok = await ejecutar(t, () => Api.anular(t.dataset.anular, t.dataset.id, motivo), "Registro anulado.");
        if (ok) await cargarAdmin();
        return;
    }

    if (t.dataset.cerrarTurno) {
        const hora = await UI.pedirHoraCierre(t.dataset.emp || "Empleado", t.dataset.fecha || "");
        if (!hora) return;
        const ok = await ejecutar(t, () => Api.cerrarAsistencia(t.dataset.cerrarTurno, hora), "Turno cerrado correctamente.");
        if (ok) await cargarAdmin();
        return;
    }

    if (t.dataset.verAud) {
        const item = Estado.datos.auditoria.find((x) => String(x.id) === t.dataset.verAud);
        if (item) UI.mostrarDetalleAuditoria(item);
        return;
    }

    if (t.dataset.guardarArt) {
        const id = t.dataset.guardarArt;
        const input = document.querySelector(`[data-nombre-art="${CSS.escape(id)}"]`);
        const nombre = input ? input.value.trim() : "";
        if (nombre.length < 2) { toast("El nombre no puede estar vacío.", "error"); return; }
        const ok = await ejecutar(t, () => Api.actualizarArticulo(id, { nombre }), "Nombre actualizado.");
        if (ok) await recargarCatalogo();
        return;
    }

    if (t.dataset.toggleArt) {
        const activo = t.dataset.activo !== "true";
        const ok = await ejecutar(t, () => Api.actualizarArticulo(t.dataset.toggleArt, { activo }),
            activo ? "Artículo activado." : "Artículo desactivado.");
        if (ok) await recargarCatalogo();
        return;
    }

    if (t.dataset.toggleUser) {
        const activo = t.dataset.activo !== "true";
        const ok = await ejecutar(t, () => Api.cambiarActivoPerfil(t.dataset.toggleUser, activo),
            activo ? "Usuario activado." : "Usuario desactivado.");
        if (ok) await cargarAdmin();
    }
}

async function recargarCatalogo() {
    try {
        Estado.articulos = await Api.articulos();
        UI.pintarFilasFormulario("adminFilas", CAMPOS_ADMIN, "adm");
        UI.pintarAdmin();
    } catch (err) {
        toast(err.message, "error");
    }
}

// ---------- Admin: registrar entrega ----------
async function guardarRegistroAdmin(e) {
    e.preventDefault();
    const msg = $("msgAdmin");
    let productos;
    try {
        productos = UI.leerFormulario("adminFilas");
    } catch (err) {
        toast(err.message, "error");
        return;
    }

    const total = Object.values(productos).reduce((s, p) => s + CAMPOS_ADMIN.reduce((a, c) => a + num(p[c]), 0), 0);
    if (total === 0) {
        msg.className = "mensaje-error";
        msg.textContent = "Ingresa al menos una cantidad mayor a 0.";
        return;
    }

    const descuadres = Object.entries(productos)
        .filter(([, p]) => p.llegaron > 0 && p.llegaron !== UI.sumaEstados(p))
        .map(([k, p]) => `${UI.nombreArticulo(k)}: llegaron ${p.llegaron}, suma ${UI.sumaEstados(p)}`);

    if (descuadres.length && !advertenciaAdminConfirmada) {
        advertenciaAdminConfirmada = true;
        $("btnGuardarAdmin").textContent = "Guardar de todos modos";
        msg.className = "mensaje-error";
        msg.textContent = "No cuadra → " + descuadres.join(" | ") + ". Corrige o vuelve a pulsar para guardar igual.";
        return;
    }

    const ok = await ejecutar($("btnGuardarAdmin"),
        () => Api.registrarEntrega(productos, $("adminObs").value), "Registro guardado en la nube.");
    if (ok) {
        $("formAdmin").reset();
        advertenciaAdminConfirmada = false;
        $("btnGuardarAdmin").textContent = "Agregar registro del Admin";
        msg.textContent = "";
        UI.actualizarDiferenciasAdmin();
        await cargarAdmin();
    }
}

// ---------- Empleado: guardar reporte ----------
async function guardarReporteEmpleado(e) {
    e.preventDefault();
    const sinNovedades = $("chkSinNovedades").checked;
    let productos;
    try {
        productos = UI.leerFormulario("empFilas");
    } catch (err) {
        toast(err.message, "error");
        return;
    }
    const total = Object.values(productos).reduce((s, p) => s + UI.sumaEstados(p), 0);

    if (!sinNovedades && total === 0) {
        toast('Ingresa al menos una cantidad o marca "Sin novedades".', "error");
        return;
    }
    if (sinNovedades && total > 0) {
        toast('Marcaste "Sin novedades" pero ingresaste cantidades.', "error");
        return;
    }

    const ok = await ejecutar($("btnGuardarReporteEmp"),
        () => Api.guardarReporte(productos, $("empObs").value, sinNovedades),
        "Reporte guardado. Ahora puedes marcar tu salida.");
    if (ok) {
        $("formEmpleado").reset();
        document.querySelectorAll("#empFilas input").forEach((i) => { i.disabled = false; });
    }
    await cargarEmpleado();
}

// ---------- Admin: crear empleado ----------
async function crearUsuario(e) {
    e.preventDefault();
    const nombre = $("uNombre").value.trim();
    const email = $("uEmail").value.trim();
    const password = $("uPass").value;
    if (nombre.length < 2) { toast("Escribe el nombre del empleado.", "error"); return; }
    if (!/^\S+@\S+\.\S+$/.test(email)) { toast("Escribe un correo válido.", "error"); return; }
    if (password.length < 8) { toast("La contraseña debe tener al menos 8 caracteres.", "error"); return; }

    const ok = await ejecutar($("btnCrearUsuario"),
        () => Api.crearEmpleado({ nombre, email, password }), `Empleado "${nombre}" creado y activo.`);
    if (ok) {
        $("formUsuario").reset();
        await cargarAdmin();
    }
}
