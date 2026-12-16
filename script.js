// ================= CONFIGURACIÓN Y USUARIOS =================
const USUARIOS = {
    admin: { password: "1234", rol: "admin", nombre: "Administrador" },
    empleado: { password: "1234", rol: "empleado", nombre: "Empleado 1" }
};

const PRODUCTOS = [
    { key: "camisolas", nombre: "Camisolas" },
    { key: "pantalones", nombre: "Pantalones" },
    { key: "camisas", nombre: "Camisas" }
];

const STORAGE_KEY = "gestion_prendas_datos_v1";

let usuarioActual = null;

// ================= UTILIDADES DE FECHA Y STORAGE =================
function getFechaHoy() {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, "0");
    const dia = String(hoy.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function getHoraActual() {
    return new Date().toLocaleTimeString("es-BO", { hour12: false });
}

function obtenerDatos() {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (guardado) {
        return JSON.parse(guardado);
    }
    return {
        adminRegistros: [],      // Datos exclusivos del administrador
        empleadoAsistencias: {}, // Control de entrada/salida por día y usuario
        empleadoReportes: []     // Reportes independientes del empleado
    };
}

function guardarDatos(datos) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(datos));
}

function leerEntero(id) {
    const val = parseInt(document.getElementById(id).value, 10);
    return isNaN(val) || val < 0 ? 0 : val;
}

// ================= INICIO Y CIERRE DE SESIÓN =================
document.getElementById("formLogin").addEventListener("submit", (e) => {
    e.preventDefault();
    const userInput = document.getElementById("usuario").value.trim().toLowerCase();
    const passInput = document.getElementById("password").value;
    const errorEl = document.getElementById("errorLogin");

    if (USUARIOS[userInput] && USUARIOS[userInput].password === passInput) {
        usuarioActual = { username: userInput, ...USUARIOS[userInput] };
        errorEl.textContent = "";
        mostrarAplicacion();
    } else {
        errorEl.textContent = "Usuario o contraseña incorrectos.";
    }
});

document.getElementById("btnCerrarSesion").addEventListener("click", () => {
    usuarioActual = null;
    document.getElementById("formLogin").reset();
    document.getElementById("appSection").classList.add("oculto");
    document.getElementById("loginSection").classList.remove("oculto");
});

function mostrarAplicacion() {
    document.getElementById("loginSection").classList.add("oculto");
    document.getElementById("appSection").classList.remove("oculto");
    document.getElementById("fechaActual").textContent = `Fecha: ${getFechaHoy()}`;
    document.getElementById("infoUsuario").textContent = `${usuarioActual.nombre} (${usuarioActual.rol})`;

    const adminSec = document.getElementById("adminSection");
    const empSec = document.getElementById("empleadoSection");

    if (usuarioActual.rol === "admin") {
        document.getElementById("tituloPanel").textContent = "Panel de Administrador";
        adminSec.classList.remove("oculto");
        empSec.classList.add("oculto");
        renderizarPanelAdmin();
    } else {
        document.getElementById("tituloPanel").textContent = "Panel de Empleado";
        empSec.classList.remove("oculto");
        adminSec.classList.add("oculto");
        renderizarPanelEmpleado();
    }
}

// ================= LÓGICA DEL ADMINISTRADOR =================
document.getElementById("formAdmin").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!usuarioActual || usuarioActual.rol !== "admin") return;

    const productosRegistrados = {};
    let totalIngresado = 0;

    PRODUCTOS.forEach(({ key }) => {
        const fila = {
            llegaron: leerEntero(`admin-${key}-llegaron`),
            listas: leerEntero(`admin-${key}-listas`),
            defectuosas: leerEntero(`admin-${key}-defectuosas`),
            sucias: leerEntero(`admin-${key}-sucias`),
            faltan: leerEntero(`admin-${key}-faltan`)
        };
        totalIngresado += fila.llegaron + fila.listas + fila.defectuosas + fila.sucias + fila.faltan;
        productosRegistrados[key] = fila;
    });

    if (totalIngresado === 0) {
        alert("Ingresa al menos una cantidad mayor a 0 antes de guardar.");
        return;
    }

    const datos = obtenerDatos();
    datos.adminRegistros.push({
        fecha: getFechaHoy(),
        hora: getHoraActual(),
        productos: productosRegistrados
    });
    guardarDatos(datos);

    document.getElementById("formAdmin").reset();
    document.getElementById("msgAdmin").textContent = "Registro guardado correctamente.";
    setTimeout(() => { document.getElementById("msgAdmin").textContent = ""; }, 3000);

    renderizarPanelAdmin();
});

function renderizarPanelAdmin() {
    const datos = obtenerDatos();

    // 1. Totales acumulados exclusivos del Admin
    const totales = {
        camisolas: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 },
        pantalones: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 },
        camisas: { llegaron: 0, listas: 0, defectuosas: 0, sucias: 0, faltan: 0 }
    };

    datos.adminRegistros.forEach((reg) => {
        PRODUCTOS.forEach(({ key }) => {
            totales[key].llegaron += reg.productos[key].llegaron;
            totales[key].listas += reg.productos[key].listas;
            totales[key].defectuosas += reg.productos[key].defectuosas;
            totales[key].sucias += reg.productos[key].sucias;
            totales[key].faltan += reg.productos[key].faltan;
        });
    });

    const tbodyTotales = document.getElementById("tablaTotalesAdmin");
    tbodyTotales.innerHTML = PRODUCTOS.map(({ key, nombre }) => `
        <tr>
            <td><strong>${nombre}</strong></td>
            <td>${totales[key].llegaron}</td>
            <td>${totales[key].listas}</td>
            <td>${totales[key].defectuosas}</td>
            <td>${totales[key].sucias}</td>
            <td>${totales[key].faltan}</td>
        </tr>
    `).join("");

    // 2. Asistencias de empleados
    const tbodyAsistencia = document.getElementById("tablaAsistenciaAdmin");
    const asistencias = Object.values(datos.empleadoAsistencias).reverse();

    if (asistencias.length === 0) {
        tbodyAsistencia.innerHTML = `<tr><td colspan="5">Aún no hay asistencias registradas.</td></tr>`;
    } else {
        tbodyAsistencia.innerHTML = asistencias.map((a) => `
            <tr>
                <td>${a.fecha}</td>
                <td>${a.nombre}</td>
                <td>${a.entrada || "-"}</td>
                <td>${a.reporteCompletado ? "Completado" : "Pendiente"}</td>
                <td>${a.salida || "En turno"}</td>
            </tr>
        `).join("");
    }

    // 3. Reportes independientes de empleados
    const tbodyReportes = document.getElementById("tablaReportesEmpleadosAdmin");
    if (datos.empleadoReportes.length === 0) {
        tbodyReportes.innerHTML = `<tr><td colspan="7">Aún no hay reportes enviados por empleados.</td></tr>`;
    } else {
        let filas = "";
        [...datos.empleadoReportes].reverse().forEach((rep) => {
            PRODUCTOS.forEach(({ key, nombre }) => {
                const p = rep.productos[key];
                filas += `
                    <tr>
                        <td>${rep.fecha} ${rep.hora}</td>
                        <td>${rep.nombre}</td>
                        <td><strong>${nombre}</strong></td>
                        <td>${p.listas}</td>
                        <td>${p.defectuosas}</td>
                        <td>${p.sucias}</td>
                        <td>${p.faltan}</td>
                    </tr>
                `;
            });
        });
        tbodyReportes.innerHTML = filas;
    }
}

// ================= LÓGICA DEL EMPLEADO =================
function obtenerClaveAsistenciaHoy() {
    return `${getFechaHoy()}_${usuarioActual.username}`;
}

function renderizarPanelEmpleado() {
    const datos = obtenerDatos();
    const clave = obtenerClaveAsistenciaHoy();
    const asistencia = datos.empleadoAsistencias[clave] || null;

    const btnEntrada = document.getElementById("btnEntrada");
    const btnSalida = document.getElementById("btnSalida");
    const estadoBox = document.getElementById("estadoJornada");
    const btnGuardarReporte = document.getElementById("btnGuardarReporteEmp");
    const inputsEmp = document.querySelectorAll("#formEmpleado input");

    if (!asistencia) {
        // Aún no marca entrada hoy
        estadoBox.textContent = "Aún no has marcado tu entrada hoy. Haz clic en 'Marcar Entrada' para iniciar tu jornada.";
        btnEntrada.disabled = false;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    } else if (asistencia.entrada && !asistencia.reporteCompletado) {
        // Ya marcó entrada (bloqueada por el resto del día), falta el reporte
        estadoBox.textContent = `Entrada marcada a las ${asistencia.entrada}. Antes de marcar tu salida, registra el estado de las prendas.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = false;
        inputsEmp.forEach((inp) => inp.disabled = false);
    } else if (asistencia.entrada && asistencia.reporteCompletado && !asistencia.salida) {
        // Reporte listo, habilitada la salida
        estadoBox.textContent = `Entrada: ${asistencia.entrada} | Reporte diario guardado. Ya puedes marcar tu salida.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = false;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    } else {
        // Jornada finalizada por hoy
        estadoBox.textContent = `Jornada finalizada hoy. Entrada: ${asistencia.entrada} | Salida: ${asistencia.salida}.`;
        btnEntrada.disabled = true;
        btnSalida.disabled = true;
        btnGuardarReporte.disabled = true;
        inputsEmp.forEach((inp) => inp.disabled = true);
    }

    // Historial propio del empleado
    const tbody = document.getElementById("tablaMiHistorialEmp");
    const misReportes = datos.empleadoReportes
        .filter((r) => r.usuario === usuarioActual.username)
        .reverse();

    if (misReportes.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6">Todavía no has enviado ningún reporte.</td></tr>`;
    } else {
        let filas = "";
        misReportes.forEach((rep) => {
            PRODUCTOS.forEach(({ key, nombre }) => {
                const p = rep.productos[key];
                filas += `
                    <tr>
                        <td>${rep.fecha} ${rep.hora}</td>
                        <td><strong>${nombre}</strong></td>
                        <td>${p.listas}</td>
                        <td>${p.defectuosas}</td>
                        <td>${p.sucias}</td>
                        <td>${p.faltan}</td>
                    </tr>
                `;
            });
        });
        tbody.innerHTML = filas;
    }
}

// Marcar Entrada (solo 1 vez por día)
document.getElementById("btnEntrada").addEventListener("click", () => {
    const datos = obtenerDatos();
    const clave = obtenerClaveAsistenciaHoy();

    if (datos.empleadoAsistencias[clave]) {
        alert("Ya marcaste tu entrada el día de hoy.");
        return;
    }

    datos.empleadoAsistencias[clave] = {
        fecha: getFechaHoy(),
        usuario: usuarioActual.username,
        nombre: usuarioActual.nombre,
        entrada: getHoraActual(),
        reporteCompletado: false,
        salida: null
    };

    guardarDatos(datos);
    renderizarPanelEmpleado();
});

// Guardar reporte diario del empleado (desbloquea el botón de salida)
document.getElementById("formEmpleado").addEventListener("submit", (e) => {
    e.preventDefault();
    const datos = obtenerDatos();
    const clave = obtenerClaveAsistenciaHoy();
    const asistencia = datos.empleadoAsistencias[clave];

    if (!asistencia || !asistencia.entrada) {
        alert("Primero debes marcar tu entrada.");
        return;
    }
    if (asistencia.reporteCompletado) {
        alert("Ya registraste tu reporte de prendas hoy.");
        return;
    }

    const productosReporte = {};
    PRODUCTOS.forEach(({ key }) => {
        productosReporte[key] = {
            listas: leerEntero(`emp-${key}-listas`),
            defectuosas: leerEntero(`emp-${key}-defectuosas`),
            sucias: leerEntero(`emp-${key}-sucias`),
            faltan: leerEntero(`emp-${key}-faltan`)
        };
    });

    datos.empleadoReportes.push({
        fecha: getFechaHoy(),
        hora: getHoraActual(),
        usuario: usuarioActual.username,
        nombre: usuarioActual.nombre,
        productos: productosReporte
    });

    asistencia.reporteCompletado = true;
    guardarDatos(datos);

    document.getElementById("formEmpleado").reset();
    document.getElementById("msgEmpleado").textContent = "Reporte guardado. Ahora puedes marcar tu salida.";
    setTimeout(() => { document.getElementById("msgEmpleado").textContent = ""; }, 4000);

    renderizarPanelEmpleado();
});

// Marcar Salida (solo después de entrada + reporte)
document.getElementById("btnSalida").addEventListener("click", () => {
    const datos = obtenerDatos();
    const clave = obtenerClaveAsistenciaHoy();
    const asistencia = datos.empleadoAsistencias[clave];

    if (!asistencia || !asistencia.entrada) {
        alert("Primero debes marcar tu entrada.");
        return;
    }
    if (!asistencia.reporteCompletado) {
        alert("Debes registrar las prendas listas, defectuosas, sucias y faltantes antes de marcar tu salida.");
        return;
    }
    if (asistencia.salida) {
        alert("Ya marcaste tu salida hoy.");
        return;
    }

    asistencia.salida = getHoraActual();
    guardarDatos(datos);
    renderizarPanelEmpleado();
});