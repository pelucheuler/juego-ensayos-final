import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, setDoc, getDoc, collection, query, orderBy, onSnapshot, updateDoc, arrayUnion } from 'firebase/firestore';
import { CheckCircle, XCircle, Users, Scale, AlertTriangle, ChevronRight, CornerDownRight, Zap } from 'lucide-react';

// --- CONFIGURACIÓN E INICIALIZACIÓN DE FIREBASE ---
// Variables globales proporcionadas por el entorno (MANDATORIO USAR ESTAS)
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Inicialización fuera del componente para evitar recreación
const app = Object.keys(firebaseConfig).length > 0 ? initializeApp(firebaseConfig) : null;
const db = app ? getFirestore(app) : null;
const auth = app ? getAuth(app) : null;

// --- CONFIGURACIÓN DEL JUEGO ---
const GAME_TITLE = "Control de Calidad Química: El Desafío de los Ensayos";
const MAX_TEAMS = 6;
const MAX_SCORE = 100;
const QUESTIONS_PER_PHASE = 3;

const PHASES = [
  { name: "Fase 1: Ensayos Estructurales", icon: <Users />, questions: 3 },
  { name: "Fase 2: Aplicación y Normas", icon: <Scale />, questions: 3 },
  { name: "Fase 3: Metrología y Trazabilidad", icon: <CheckCircle />, questions: 3 },
  { name: "Fase 4: Análisis de Fallas (Árbol)", icon: <AlertTriangle />, questions: 1 },
];

const QUESTIONS = {
    // Fase 1: Destructivos vs No Destructivos (PND vs PD)
    'Fase 1: Ensayos Estructurales': [
        { q: "¿Qué tipo de ensayo es el **Análisis Gravimétrico** para determinar la humedad?", type: 'choice', options: ['Físico No Destructivo', 'Químico Destructivo', 'Físico Destructivo'], answer: 'Químico Destructivo' },
        { q: "Ensayo ideal para inspeccionar **grietas internas** en un tanque de almacenamiento sin dañarlo.", type: 'choice', options: ['Dureza Brinell', 'Ensayo por Ultrasonido (NDT)', 'Prueba de Tensión'], answer: 'Ensayo por Ultrasonido (NDT)' },
        { q: "¿Qué requiere obligatoriamente una **Prueba de Tensión** para medir la resistencia a la rotura?", type: 'choice', options: ['Muestras intactas', 'Destrucción de la muestra', 'Una cámara oscura'], answer: 'Destrucción de la muestra' }
    ],
    // Fase 2: Aplicación y Normas (Químico vs Físico)
    'Fase 2: Aplicación y Normas': [
        { q: "Método para medir la **viscosidad** (físico) de un lubricante.", type: 'choice', options: ['Espectroscopía IR', 'Viscosímetro (ASTM D445)', 'Titulación'], answer: 'Viscosímetro (ASTM D445)' },
        { q: "Norma técnica que se usa para verificar el **punto de inflamación** (flash point) de combustibles.", type: 'choice', options: ['ISO 9001', 'ASTM D93', 'ANSI C63'], answer: 'ASTM D93' },
        { q: "Para determinar el contenido exacto de **Cloruro de Sodio (NaCl)** en una solución, ¿qué ensayo químico se requiere?", type: 'choice', options: ['Análisis Termogravimétrico (TGA)', 'Titulación por Precipitación (Mohr)', 'Microscopía Electrónica'], answer: 'Titulación por Precipitación (Mohr)' }
    ],
    // Fase 3: Metrología y Trazabilidad
    'Fase 3: Metrología y Trazabilidad': [
        { q: "¿Qué concepto mide la **proximidad** entre las mediciones obtenidas y el **valor verdadero**?", type: 'choice', options: ['Precisión', 'Incertidumbre', 'Exactitud'], answer: 'Exactitud' },
        { q: "La cadena ininterrumpida de comparaciones hasta un estándar nacional/internacional define la...", type: 'choice', options: ['Recalibración', 'Trazabilidad Metrológica', 'Repetibilidad'], answer: 'Trazabilidad Metrológica' },
        { q: "Si la **Incertidumbre** de un termómetro es $\\pm 0.5^\\circ\\text{C}$, y la lectura es $100.0^\\circ\\text{C}$, ¿cuál es el rango real del valor?", type: 'choice', options: ['$99.5^\\circ\\text{C}$ a $100.5^\\circ\\text{C}$', '$100.0^\\circ\\text{C}$ a $100.5^\\circ\\text{C}$', '$99.0^\\circ\\text{C}$ a $101.0^\\circ\\text{C}$'], answer: '$99.5^\\circ\\text{C}$ a $100.5^\\circ\\text{C}$' }
    ]
};

// --- ÁRBOL DE DECISIÓN DE FALLAS (Fase 4 - Ahora para Clasificación) ---
const FALLA_SCENARIOS = [
    { 
        scenario: "El CEP reporta pH = 10.5 (LCS 10.3). La medición manual con un equipo calibrado da 8.0.", 
        category: 'INSTRUMENTO', // Causa: Falla en el sistema de medición (Falsa Alarma)
        correct_answer: "Falla del Instrumento (Falsa Alarma)"
    },
    { 
        scenario: "El monitoreo de vibración de la bomba de dosificación ha estado sobre el límite de advertencia (PdM) durante 3 horas.", 
        category: 'PROCESO', // Causa: Falla inminente que afectará la calidad (Falla Verdadera)
        correct_answer: "Falla Real (Problema de Proceso)"
    },
    {
        scenario: "El resultado de pureza es 99.1% (LCI 99.0%). La incertidumbre de la medición es $\\pm 0.2\\%$.",
        category: 'INSTRUMENTO', // Causa: La medición no es lo suficientemente buena para el límite (Falla No Detectada por Metrología)
        correct_answer: "Falla del Instrumento (Falsa Alarma)"
    }
];

// --- COMPONENTE PRINCIPAL ---
const App = () => {
    const [teamName, setTeamName] = useState('');
    const [userId, setUserId] = useState(null);
    const [authReady, setAuthReady] = useState(false);
    const [teamData, setTeamData] = useState(null);
    const [teamsRanking, setTeamsRanking] = useState([]);
    const [currentPhaseIndex, setCurrentPhaseIndex] = useState(0);
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const [gameStarted, setGameStarted] = useState(false);
    const [error, setError] = useState(null);
    const [isRegistered, setIsRegistered] = useState(false);

    // Firestore paths
    const getTeamsCollectionRef = useCallback(() => collection(db, `artifacts/${appId}/public/data/teams`), []);
    const getTeamDocRef = useCallback((uid) => doc(db, `artifacts/${appId}/public/data/teams`, uid), []);
    
    // --- EFECTO DE AUTENTICACIÓN ---
    useEffect(() => {
        if (!app) {
            setError("Firebase no está configurado. La funcionalidad de registro y guardado no funcionará.");
            setAuthReady(true);
            return;
        }

        const signInAndSetUser = async () => {
            try {
                if (initialAuthToken) {
                    const userCredential = await signInWithCustomToken(auth, initialAuthToken);
                    setUserId(userCredential.user.uid);
                } else {
                    const userCredential = await signInAnonymously(auth);
                    setUserId(userCredential.user.uid);
                }
                setAuthReady(true);
            } catch (err) {
                console.error("Error signing in:", err);
                setError("Error de autenticación. No se puede acceder a la base de datos.");
                setAuthReady(true);
            }
        };
        signInAndSetUser();
    }, [initialAuthToken]);

    // --- EFECTO DE LECTURA DE DATOS DEL EQUIPO Y RANKING ---
    useEffect(() => {
        if (!authReady || !db) return;

        // 1. Escuchar ranking en tiempo real
        const q = query(getTeamsCollectionRef(), orderBy("score", "desc"));
        const unsubscribeRanking = onSnapshot(q, (snapshot) => {
            let ranking = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            
            // Ordenación de clientes para resolver empates por última actualización.
            ranking.sort((a, b) => {
                if (b.score !== a.score) {
                    return b.score - a.score;
                }
                const timeA = a.lastUpdate?.toDate ? a.lastUpdate.toDate().getTime() : new Date(0).getTime();
                const timeB = b.lastUpdate?.toDate ? b.lastUpdate.toDate().getTime() : new Date(0).getTime();
                return timeB - timeA;
            });

            setTeamsRanking(ranking);
            
            // 2. Cargar datos del equipo actual si ya está registrado
            if (userId && ranking.some(team => team.id === userId)) {
                const currentTeam = ranking.find(team => team.id === userId);
                setTeamData(currentTeam);
                setTeamName(currentTeam.name);
                setIsRegistered(true);
                if (currentTeam.currentPhase !== undefined) {
                    setCurrentPhaseIndex(currentTeam.currentPhase);
                    setCurrentQuestionIndex(currentTeam.currentQuestion || 0);
                    setGameStarted(true);
                }
            }
        }, (err) => {
            console.error("Error fetching ranking:", err);
            setError("Error al cargar el ranking.");
        });

        return () => unsubscribeRanking();
    }, [authReady, userId]);

    // --- MANEJADORES DE ACCIONES ---

    const handleRegisterTeam = async () => {
        if (!teamName.trim() || !userId) {
            setError("Debe ingresar un nombre de equipo.");
            return;
        }
        if (teamsRanking.length >= MAX_TEAMS && !teamsRanking.some(t => t.id === userId)) {
             setError(`Ya hay ${MAX_TEAMS} equipos registrados. No se permite más registro.`);
             return;
        }

        try {
            const initialData = {
                name: teamName,
                score: teamData?.score || 0,
                currentPhase: teamData?.currentPhase || 0,
                currentQuestion: teamData?.currentQuestion || 0,
                lastUpdate: new Date(),
                results: teamData?.results || [],
                completed: teamData?.completed || false,
            };
            await setDoc(getTeamDocRef(userId), initialData);
            setIsRegistered(true);
            setGameStarted(true);
            setError(null);
            addLog("Registro", `Equipo '${teamName}' registrado con éxito. ¡Comiencen!`);
        } catch (err) {
            console.error("Error registering team:", err);
            setError("Error al registrar el equipo. Intente de nuevo.");
        }
    };
    
    const addLog = async (type, message) => {
        if (!userId) return;
        try {
            await updateDoc(getTeamDocRef(userId), {
                log: arrayUnion({
                    timestamp: new Date().toISOString(),
                    type,
                    message
                })
            });
        } catch (err) {
            console.warn("Could not log action to Firestore:", err);
        }
    };

    const handleAnswer = async (selectedAnswer) => {
        if (teamData.completed) return;

        const currentPhaseName = PHASES[currentPhaseIndex].name;
        const currentQuestionSet = QUESTIONS[currentPhaseName] || FALLA_SCENARIOS;
        const currentQuestion = currentQuestionSet[currentQuestionIndex];

        let isCorrect = false;
        let scoreIncrement = 0;
        
        // 1. Determinar el texto de la respuesta enviada de forma segura
        let finalSubmittedText;
        let correctAnswer;

        if (currentPhaseName === 'Fase 4: Análisis de Fallas (Árbol)') {
            // Fase 4 (Clasificación): selectedAnswer es la CATEGORÍA ('INSTRUMENTO' o 'PROCESO')
            finalSubmittedText = String(selectedAnswer || 'NO_RESPUESTA_REGISTRADA');
            correctAnswer = currentQuestion.category;
            isCorrect = finalSubmittedText === correctAnswer;
            scoreIncrement = isCorrect ? 30 : -10; 
        } else {
            // Fases 1-3 (Selección Múltiple): selectedAnswer es la cadena de opción
            finalSubmittedText = String(selectedAnswer || 'NO_RESPUESTA_REGISTRADA');
            correctAnswer = currentQuestion.answer;
            isCorrect = finalSubmittedText === correctAnswer;
            scoreIncrement = isCorrect ? 10 : -5;
        }
        
        const logMessage = `${currentPhaseName} - Respuesta: ${finalSubmittedText}. ${isCorrect ? 'Correcta.' : 'Incorrecta.'}`;

        // --- Actualizar estado local y de Firestore ---
        let newScore = Math.max(0, teamData.score + scoreIncrement);
        let newQIndex = currentQuestionIndex + 1;
        let newPIndex = currentPhaseIndex;
        let isGameCompleted = false;

        if (newQIndex >= currentQuestionSet.length) {
            newQIndex = 0;
            newPIndex += 1;
            if (newPIndex >= PHASES.length) {
                isGameCompleted = true;
            }
        }
        
        const newResult = {
            phase: currentPhaseName,
            question: currentQuestion.q || currentQuestion.scenario,
            submitted: finalSubmittedText,
            correct: isCorrect,
            points: scoreIncrement,
            time: new Date(),
        };

        try {
            await updateDoc(getTeamDocRef(userId), {
                score: newScore,
                currentPhase: newPIndex,
                currentQuestion: newQIndex,
                lastUpdate: new Date(),
                completed: isGameCompleted,
                results: arrayUnion(newResult),
            });
            
            setTeamData(prev => ({ 
                ...prev, 
                score: newScore, 
                currentPhase: newPIndex, 
                currentQuestion: newQIndex,
                completed: isGameCompleted
            }));
            setCurrentPhaseIndex(newPIndex);
            setCurrentQuestionIndex(newQIndex);
            addLog("Respuesta", logMessage);

        } catch (err) {
            console.error("Error al guardar respuesta:", err);
            setError("Error al guardar la respuesta.");
        }
    };

    const currentPhase = PHASES[currentPhaseIndex];
    const currentQuestionSet = currentPhase && (QUESTIONS[currentPhase.name] || FALLA_SCENARIOS);
    const currentQuestion = currentQuestionSet && currentQuestionSet[currentQuestionIndex];
    
    // --- COMPONENTES DE VISTA ---

    if (!authReady) {
        return <div className="p-8 text-center text-white bg-gray-800 rounded-lg">Cargando autenticación y datos...</div>;
    }

    const renderRanking = () => (
        <div className="md:col-span-1 bg-white p-6 rounded-xl shadow-xl">
            <h2 className="text-2xl font-bold mb-4 text-scada-blue flex items-center"><Users className="mr-2"/> Tablero de Líderes</h2>
            {teamsRanking.length === 0 ? (
                <p className="text-gray-500">Aún no hay equipos registrados.</p>
            ) : (
                <ul className="space-y-3">
                    {teamsRanking.map((team, index) => (
                        <li key={team.id} className={`p-3 rounded-lg flex justify-between items-center transition duration-300 ${team.id === userId ? 'bg-scada-yellow/30 border-l-4 border-scada-orange' : 'bg-gray-100'}`}>
                            <span className="font-extrabold text-lg text-gray-800">{index + 1}. {team.name}</span>
                            <span className={`px-3 py-1 rounded-full font-bold text-white ${team.completed ? 'bg-purple-600' : 'bg-scada-green'}`}>
                                {team.score} Pts
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            <p className="mt-4 text-sm text-red-600">Máximo: {MAX_TEAMS} equipos.</p>
        </div>
    );

    const renderRegistration = () => (
        <div className="md:col-span-2 bg-white p-8 rounded-xl shadow-xl space-y-6">
            <h2 className="3xl font-bold text-scada-blue">Registro de Equipo</h2>
            {error && <p className="text-red-500 font-semibold">{error}</p>}
            <p className="text-gray-600">Para comenzar el desafío, ingrese el nombre de su equipo y regístrese. Su progreso será guardado automáticamente.</p>
            
            {teamsRanking.some(t => t.id === userId) && teamData && (
                <p className="text-scada-green font-bold">¡Ya está registrado como "{teamData.name}"! Puede comenzar o continuar el juego.</p>
            )}

            <input
                type="text"
                className="w-full p-3 border-2 border-gray-300 rounded-lg focus:border-scada-blue focus:ring-scada-blue"
                placeholder="Nombre del Equipo (Ej: Los Analistas Químicos)"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                disabled={!userId || teamData?.completed}
            />

            <button
                onClick={handleRegisterTeam}
                className="w-full p-3 bg-scada-green hover:bg-green-700 text-white font-bold rounded-lg transition duration-300 disabled:opacity-50"
                disabled={!userId || teamData?.completed || teamName.trim() === ''}
            >
                {teamData ? "Continuar Desafío" : "Registrar y Comenzar"}
            </button>
        </div>
    );
    
    const renderGame = () => (
        <div className="md:col-span-2 bg-white p-8 rounded-xl shadow-2xl space-y-8">
            {teamData.completed ? (
                <div className="text-center p-10 bg-green-50 rounded-lg">
                    <CheckCircle size={64} className="text-scada-green mx-auto mb-4"/>
                    <h2 className="text-3xl font-bold text-scada-green">¡FELICITACIONES, {teamData.name.toUpperCase()}!</h2>
                    <p className="text-xl mt-2">Han completado todas las fases del desafío.</p>
                    <p className="2xl font-extrabold mt-4 text-gray-800">Puntuación Final: {teamData.score} Pts</p>
                    <p className="mt-4 text-gray-600">Su resultado se ha registrado en el Tablero de Líderes. Utilice el log para revisar sus decisiones.</p>
                </div>
            ) : (
                <PhaseContainer 
                    teamData={teamData}
                    currentPhaseIndex={currentPhaseIndex}
                    totalPhases={PHASES.length}
                    currentPhase={currentPhase}
                    currentQuestion={currentQuestion}
                    currentQuestionSet={currentQuestionSet}
                    currentQuestionIndex={currentQuestionIndex}
                    handleAnswer={handleAnswer}
                />
            )}
        </div>
    );

    return (
        <div className="min-h-screen p-4 bg-gray-100">
            <header className="py-4 mb-6 text-center bg-white shadow-md rounded-lg">
                <h1 className="text-3xl font-extrabold text-gray-900">{GAME_TITLE}</h1>
                <p className="text-sm text-gray-500">Supervisión de Procesos en la Industria Química</p>
            </header>
            
            {/* Contenedor Principal: 2 columnas, una para el juego, otra para el ranking */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto">
                
                {/* Columna de Juego/Registro */}
                <div className="md:col-span-2 space-y-6">
                    {error && <div className="p-4 bg-red-100 text-red-700 rounded-lg font-semibold">{error}</div>}
                    
                    {(!isRegistered || !gameStarted) ? renderRegistration() : renderGame()}
                    
                    {/* Log de Actividad del Equipo (Solo visible si está registrado) */}
                    {isRegistered && teamData && (
                        <LogPanel teamData={teamData}/>
                    )}
                </div>

                {/* Columna de Ranking */}
                {renderRanking()}
            </div>
        </div>
    );
};

// --- COMPONENTES SECUNDARIOS ---

const PhaseContainer = ({ teamData, currentPhaseIndex, totalPhases, currentPhase, currentQuestion, currentQuestionSet, currentQuestionIndex, handleAnswer }) => {
    
    const isFase4 = currentPhase.name === 'Fase 4: Análisis de Fallas (Árbol)';
    const progress = (currentPhaseIndex / totalPhases) * 100;

    return (
        <div className="space-y-6">
            
            {/* Barra de Progreso y Puntuación */}
            <div className="flex justify-between items-center pb-4 border-b">
                <div>
                    <p className="2xl font-bold text-gray-800 flex items-center">
                        {currentPhase.icon} <span className="ml-2">{currentPhase.name}</span>
                    </p>
                    <p className="text-sm text-gray-500">Pregunta {currentQuestionIndex + 1} de {currentQuestionSet.length}</p>
                </div>
                <div className="text-right">
                    <p className="text-4xl font-extrabold text-scada-orange">{teamData.score} Pts</p>
                    <p className="text-sm text-gray-600">Equipo: {teamData.name}</p>
                </div>
            </div>
            
            {/* Barra de Progreso General */}
            <div className="w-full bg-gray-200 rounded-full h-2.5">
                <div className="bg-scada-blue h-2.5 rounded-full transition-all duration-700" style={{ width: `${progress}%` }}></div>
            </div>

            {/* Contenido de la Pregunta */}
            {isFase4 ? (
                <FallaCategorizationGame
                    scenario={currentQuestion.scenario}
                    handleAnswer={handleAnswer}
                />
            ) : (
                <QuestionBlock
                    currentQuestion={currentQuestion}
                    handleAnswer={handleAnswer}
                />
            )}
        </div>
    );
};

const QuestionBlock = ({ currentQuestion, handleAnswer }) => (
    <>
        <div className="p-5 border-2 border-scada-blue/50 rounded-lg bg-blue-50 space-y-4">
            <p className="text-lg font-semibold text-gray-700">
                {currentQuestion.q}
            </p>
        </div>
        
        {/* Opciones de Respuesta */}
        <div className="space-y-3">
            {currentQuestion.options.map((option, index) => (
                <button
                    key={index}
                    onClick={() => handleAnswer(option)}
                    className={`w-full text-left p-4 rounded-lg border-2 transition duration-200 
                        bg-gray-100 hover:bg-scada-green/20 border-gray-300`}
                >
                    <p className="text-base font-medium">{option}</p>
                </button>
            ))}
        </div>
    </>
);

const FallaCategorizationGame = ({ scenario, handleAnswer }) => {
    
    // Categoría Correcta: Simulación de arrastrar y soltar con botones de destino
    const handleCategoryClick = (category) => {
        handleAnswer(category); // category será 'INSTRUMENTO' o 'PROCESO'
    };

    return (
        <div className="space-y-6">
            <div className="p-5 border-2 border-scada-red/50 rounded-lg bg-red-50 space-y-4">
                <p className="text-xl font-extrabold text-scada-red flex items-center">
                    <Zap className="mr-2"/> ESCENARIO DE FALLA CRÍTICA
                </p>
                <p className="text-lg font-semibold text-gray-700">
                    {scenario}
                </p>
            </div>

            <div className="mt-6 p-4 bg-yellow-100 border-l-4 border-scada-orange rounded-lg">
                <p className="font-bold text-gray-700">Decisión del Supervisor (Seleccione el Destino del Diagnóstico):</p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* Destino A: Falla del Instrumento (Falsa Alarma o Incertidumbre) */}
                <div 
                    onClick={() => handleCategoryClick('INSTRUMENTO')}
                    className="p-6 rounded-lg border-4 border-gray-300 bg-red-100 cursor-pointer hover:border-red-500 transition duration-200 shadow-lg"
                >
                    <p className="text-xl font-bold text-red-700">DESTINO 1: Instrumento/Medición</p>
                    <p className="mt-2 text-sm text-gray-700">La alarma es una **Falsa Alarma** o un **Error de Tipo I**. La causa raíz es el equipo de medición o metrología, no el proceso químico.</p>
                </div>
                
                {/* Destino B: Falla Real del Proceso */}
                 <div 
                    onClick={() => handleCategoryClick('PROCESO')}
                    className="p-6 rounded-lg border-4 border-gray-300 bg-green-100 cursor-pointer hover:border-green-700 transition duration-200 shadow-lg"
                >
                    <p className="text-xl font-bold text-green-800">DESTINO 2: Falla Real del Proceso</p>
                    <p className="mt-2 text-sm text-gray-700">La alarma es **Verdadera** o una **Falla de Tipo II**. La causa raíz es una desviación crítica en la química, temperatura, o materia prima.</p>
                </div>
            </div>
        </div>
    );
};

const LogPanel = ({ teamData }) => {
    return (
        <div className="p-6 bg-gray-800 rounded-xl shadow-xl">
            <h2 className="2xl font-bold mb-4 text-scada-green">Registro de Log</h2>
            <div className="h-48 overflow-y-auto space-y-2">
                {teamData.results && teamData.results.slice().reverse().map((res, index) => (
                    <div key={index} className="p-2 text-xs rounded-md bg-gray-700 bitacora">
                        <p className={`font-bold ${res.correct ? 'text-scada-green' : 'text-scada-red'}`}>
                            {res.phase}: {res.correct ? '¡Correcto!' : 'Incorrecto!'} ({res.points > 0 ? `+${res.points}` : res.points} Pts)
                        </p>
                        <p className="text-gray-400">Pregunta: {res.question.substring(0, 50)}...</p>
                        <p className="text-gray-400">Respuesta enviada: {res.submitted.substring(0, 60)}...</p>
                    </div>
                ))}
            </div>
        </div>
    );
};

// Exportar componente principal
export default App;
